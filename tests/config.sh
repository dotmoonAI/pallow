# The tests' pretend server is on this computer, which the app we ship isn't allowed to talk to.
export TAURI_CONFIG='{"app":{"security":{"csp":"default-src '"'none'"'; script-src '"'self'"'; style-src '"'self' 'unsafe-inline'"'; font-src '"'self'"'; img-src '"'self'"'; connect-src '"'self'"' ipc: http://ipc.localhost ws://127.0.0.1:*"}}}'
