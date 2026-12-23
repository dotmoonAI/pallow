// A small app to write into, for the test on Windows. It says what it holds in a file.
using System;
using System.Drawing;
using System.IO;
using System.Windows.Forms;

static class Program {
    [STAThread]
    static void Main(string[] args) {
        bool dark = args[1] == "dark";
        Color ground = dark ? Color.FromArgb(22, 22, 22) : Color.White, ink = dark ? Color.White : Color.Black;
        var font = new Font("Segoe UI", 15);
        var text = new TextBox { Multiline = true, Left = 40, Top = 60, Width = 660, Height = 240, BorderStyle = BorderStyle.None, BackColor = ground, ForeColor = ink, Font = font };
        var secret = new TextBox { Left = 40, Top = 330, Width = 300, UseSystemPasswordChar = true, BackColor = ground, ForeColor = ink, Font = font };
        var form = new Form { Text = "Notes", Width = 760, Height = 460, BackColor = ground, StartPosition = FormStartPosition.CenterScreen, KeyPreview = true };
        form.Controls.AddRange(new Control[] { text, secret });
        form.KeyDown += (o, e) => {
            if (e.Control && e.KeyCode == Keys.Tab) { if (text.Focused) secret.Focus(); else text.Focus(); e.SuppressKeyPress = true; }
            if (e.Control && e.KeyCode == Keys.A) { text.SelectAll(); e.SuppressKeyPress = true; }
        };
        var clock = new Timer { Interval = 60 };
        clock.Tick += delegate { try { File.WriteAllText(args[0], text.Text + "\0" + secret.Text); } catch (IOException) { } };
        clock.Start();
        Application.Run(form);
    }
}
