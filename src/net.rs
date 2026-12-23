//! Sign-in and the Pallow server. No secret lives in the app: the key to the AI stays on the server.

use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use serde::Serialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{path::PathBuf, sync::Mutex, time::Duration, time::Instant};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::TcpListener,
    sync::Notify,
};

// Both are public by design. Row Level Security protects the data.
const URL: &str = "https://fylqlenmittrkeksbmyw.supabase.co";
const KEY: &str = "sb_publishable_Y5QWrq6JsFb824tDzddhzQ_rqTtEWPU";
// Listed in Supabase under Authentication > URL Configuration > Redirect URLs.
const PORT: u16 = 53682;
const PROVIDERS: [&str; 2] = ["google", "github"];

pub const OFFLINE: &str = "offline";
pub const SIGNED_OUT: &str = "signed out";

#[derive(Clone, Debug, Serialize)]
pub struct User {
    pub name: String,
    pub email: String,
}

struct Session {
    access: String,
    refresh: String,
    until: Instant,
    user: User,
}

pub struct Net {
    http: reqwest::Client,
    url: String,
    file: PathBuf,
    session: tokio::sync::Mutex<Option<Session>>,
    cancel: Mutex<std::sync::Arc<Notify>>,
}

impl Net {
    pub fn new(folder: PathBuf) -> Self {
        // Only test builds can point at a test server. The app we ship always uses the real one.
        let url = if cfg!(feature = "driven") { std::env::var("PALLOW_URL").unwrap_or(URL.into()) } else { URL.into() };
        Self {
            http: reqwest::Client::builder()
                .connect_timeout(Duration::from_secs(8))
                .timeout(Duration::from_secs(60))
                .pool_idle_timeout(Duration::from_secs(300))
                .build()
                .expect("TLS is built in"),
            url,
            file: folder.join("session"),
            session: Default::default(),
            cancel: Default::default(),
        }
    }

    async fn auth(&self, path: &str, body: Option<Value>) -> Result<Value, (u16, String)> {
        let url = format!("{}/auth/v1/{path}", self.url);
        let request = match body {
            Some(body) => self.http.post(url).json(&body),
            None => self.http.get(url),
        };
        let response = request.header("apikey", KEY).send().await.map_err(|_| (0, OFFLINE.to_string()))?;
        let status = response.status().as_u16();
        let data: Value = response.json().await.unwrap_or_default();
        if status < 400 {
            return Ok(data);
        }
        let message = ["msg", "error_description", "message"].iter().find_map(|k| data[k].as_str()).unwrap_or("Sign-in failed.");
        Err((status, message.into()))
    }

    fn keep(&self, slot: &mut Option<Session>, data: &Value) -> Result<User, String> {
        let session = read_session(data).ok_or("Sign-in failed.")?;
        if let Some(sealed) = crate::os::vault::seal(session.refresh.as_bytes()) {
            let _ = keep_private(&self.file, &sealed);
        }
        let user = session.user.clone();
        *slot = Some(session);
        Ok(user)
    }

    /// Signs back in from the saved token. Only a rejected token is thrown away:
    /// being offline must not sign anyone out.
    async fn refresh(&self, slot: &mut Option<Session>) -> Result<Option<User>, String> {
        let saved = match slot {
            Some(s) => Some(s.refresh.clone()),
            None => std::fs::read(&self.file).ok().and_then(|b| crate::os::vault::open(&b)).and_then(|b| String::from_utf8(b).ok()),
        };
        let Some(token) = saved else { return Ok(None) };
        match self.auth("token?grant_type=refresh_token", Some(json!({ "refresh_token": token }))).await {
            Ok(data) => self.keep(slot, &data).map(Some),
            Err((400 | 401 | 403, _)) => {
                *slot = None;
                let _ = std::fs::remove_file(&self.file);
                Ok(None)
            }
            Err((_, message)) => Err(message),
        }
    }

    pub async fn restore(&self) -> Result<Option<User>, String> {
        self.refresh(&mut *self.session.lock().await).await
    }

    async fn token(&self) -> Result<String, String> {
        let mut slot = self.session.lock().await;
        if let Some(s) = slot.as_ref().filter(|s| s.until > Instant::now()) {
            return Ok(s.access.clone());
        }
        self.refresh(&mut slot).await?;
        slot.as_ref().map(|s| s.access.clone()).ok_or(SIGNED_OUT.into())
    }

    pub async fn sign_in(&self, provider: &str) -> Result<User, String> {
        if !PROVIDERS.contains(&provider) {
            return Err("Unknown sign-in.".into());
        }
        let cancel = std::sync::Arc::new(Notify::new());
        std::mem::replace(&mut *self.cancel.lock().unwrap(), cancel.clone()).notify_one();
        // Give a replaced sign-in a moment to free the port.
        let mut listener = TcpListener::bind(("127.0.0.1", PORT)).await;
        for _ in 0..20 {
            if listener.is_ok() { break }
            tokio::time::sleep(Duration::from_millis(25)).await;
            listener = TcpListener::bind(("127.0.0.1", PORT)).await;
        }
        let listener = listener.map_err(|_| format!("Another program is using port {PORT}. Close it and try again."))?;

        let mut random = [0u8; 32];
        getrandom::fill(&mut random).map_err(|_| "The computer gave no random numbers.")?;
        let verifier = URL_SAFE_NO_PAD.encode(random);
        let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(&verifier));
        crate::os::shell_open(&format!(
            "{}/auth/v1/authorize?provider={provider}&redirect_to=http%3A%2F%2F127.0.0.1%3A{PORT}%2Fcallback&code_challenge={challenge}&code_challenge_method=s256",
            self.url
        ))?;
        let code = tokio::select! {
            code = wait_for_code(listener) => code?,
            _ = cancel.notified() => return Err("replaced".into()),
            _ = tokio::time::sleep(Duration::from_secs(300)) => return Err("Sign-in took too long. Try again.".into()),
        };
        let data = self.auth("token?grant_type=pkce", Some(json!({ "auth_code": code, "code_verifier": verifier }))).await.map_err(|e| e.1)?;
        self.keep(&mut *self.session.lock().await, &data)
    }

    pub async fn sign_out(&self) {
        let _ = std::fs::remove_file(&self.file);
        if let Some(s) = self.session.lock().await.take() {
            let _ = self.http.post(format!("{}/auth/v1/logout?scope=local", self.url)).header("apikey", KEY).bearer_auth(s.access).send().await;
        }
    }

    // ---------- the Pallow server ----------

    /// With a `take` it opens the door to the transcription. Without one it says how many takes are left this week.
    pub async fn ask(&self, body: &Value) -> Result<Value, String> {
        let token = self.token().await?;
        let request = self.http.post(format!("{}/functions/v1/pallow", self.url)).header("apikey", KEY).bearer_auth(token).timeout(Duration::from_secs(12));
        let response = request.json(body).send().await.map_err(|_| OFFLINE.to_string())?;
        let status = response.status();
        let data: Value = response.json().await.unwrap_or_default();
        if status.is_success() { return Ok(data) }
        if status.as_u16() == 401 { return Err(SIGNED_OUT.into()) }
        Err(data["error"].as_str().unwrap_or("That didn’t work. Try again").into())
    }

    /// Gets a fresh sign-in ready, so that the first word doesn't have to wait for it.
    pub async fn warm(&self) { let _ = self.token().await; }
    pub async fn signed_in(&self) -> bool { self.session.lock().await.is_some() || self.file.exists() }
}

fn read_session(data: &Value) -> Option<Session> {
    let meta = &data["user"]["user_metadata"];
    let full = ["full_name", "name", "user_name"].iter().find_map(|k| meta[k].as_str()).unwrap_or("");
    Some(Session {
        access: data["access_token"].as_str()?.into(),
        refresh: data["refresh_token"].as_str()?.into(),
        until: Instant::now() + Duration::from_secs(data["expires_in"].as_u64().unwrap_or(3600).saturating_sub(60)),
        user: User { name: full.split_whitespace().next().unwrap_or("").into(), email: data["user"]["email"].as_str().unwrap_or("").into() },
    })
}

/// Pulls `code` or an error out of the browser's request. `None` means it was something else.
fn read_callback(line: &str) -> Option<Result<String, String>> {
    let path = line.strip_prefix("GET ")?.split(' ').next()?;
    let link = reqwest::Url::parse("http://127.0.0.1").ok()?.join(path).ok()?;
    if link.path() != "/callback" {
        return None;
    }
    let get = |key| link.query_pairs().find(|(k, _)| k == key).map(|(_, v)| v.into_owned());
    match (get("code"), get("error_description").or(get("error"))) {
        (Some(code), _) => Some(Ok(code)),
        (_, Some(problem)) => Some(Err(problem)),
        _ => None,
    }
}

/// The page the browser shows after signing in. Everything it needs travels inside it.
fn landing(worked: bool) -> String {
    use base64::engine::general_purpose::STANDARD;
    let portuguese = crate::os::portuguese();
    let (title, text) = match (portuguese, worked) {
        (false, true) => ("You’re in.", "Go back to Pallow. You can close this tab."),
        (false, false) => ("That didn’t work.", "Go back to Pallow and try again."),
        (true, true) => ("Pronto, entrou.", "Volte para o Pallow. Pode fechar esta aba."),
        (true, false) => ("Não deu certo.", "Volte para o Pallow e tente de novo."),
    };
    include_str!("../ui/landing.html")
        .replace("{{font}}", &STANDARD.encode(include_bytes!("../ui/hanken-latin.woff2")))
        .replace("{{state}}", if worked { "in" } else { "out" })
        .replace("{{lang}}", if portuguese { "pt-BR" } else { "en" })
        .replace("{{title}}", title)
        .replace("{{text}}", text)
}

async fn wait_for_code(listener: TcpListener) -> Result<String, String> {
    loop {
        let Ok((mut stream, _)) = listener.accept().await else { continue };
        let mut buffer = vec![0u8; 8192];
        let Ok(Ok(n)) = tokio::time::timeout(Duration::from_secs(2), stream.read(&mut buffer)).await else { continue };
        let answer = String::from_utf8_lossy(&buffer[..n]).lines().next().and_then(read_callback);
        let (status, page) = match &answer {
            Some(answer) => ("200 OK", landing(answer.is_ok())),
            None => ("404 Not Found", String::new()),
        };
        let _ = stream
            .write_all(format!("HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nConnection: close\r\n\r\n{page}", page.len()).as_bytes())
            .await;
        let _ = stream.shutdown().await;
        if let Some(answer) = answer {
            return answer;
        }
    }
}

/// Writes a file only this user may read.
fn keep_private(file: &std::path::Path, bytes: &[u8]) -> std::io::Result<()> {
    let mut how = std::fs::OpenOptions::new();
    how.write(true).create(true).truncate(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut how, 0o600);
    std::io::Write::write_all(&mut how.open(file)?, bytes)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_browser_callback() {
        assert_eq!(read_callback("GET /callback?code=a%2Bb HTTP/1.1"), Some(Ok("a+b".into())));
        assert_eq!(read_callback("GET /callback?error=x&error_description=Not+you HTTP/1.1"), Some(Err("Not you".into())));
        assert_eq!(read_callback("GET /favicon.ico HTTP/1.1"), None);
        assert_eq!(read_callback("GET /callback HTTP/1.1"), None);
        assert_eq!(read_callback("nonsense"), None);
    }

    #[test]
    fn the_landing_page_is_whole() {
        for page in [landing(true), landing(false)] {
            assert!(!page.contains("{{") && page.contains("Pallow"));
        }
    }

    #[test]
    fn reads_a_session() {
        let s = read_session(&json!({ "access_token": "a", "refresh_token": "r", "expires_in": 3600, "user": { "email": "n@x.y", "user_metadata": { "full_name": "Neil Armstrong" } } })).unwrap();
        assert_eq!((s.user.name.as_str(), s.user.email.as_str()), ("Neil", "n@x.y"));
        assert!(read_session(&json!({})).is_none());
    }
}
