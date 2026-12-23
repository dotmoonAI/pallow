// Presses keys, takes pictures and holds the clipboard, for the test on Windows. One order a line, one answer a line.
using System;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

static class Program {
    [DllImport("user32")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
    [DllImport("user32", CharSet = CharSet.Unicode)] static extern IntPtr FindWindow(string kind, string title);
    [DllImport("user32")] static extern bool SetForegroundWindow(IntPtr window);
    [DllImport("user32")] static extern bool SetProcessDPIAware();

    static void Key(byte vk, bool up) { keybd_event(vk, 0, (vk == 0xA3 ? 1u : 0u) | (up ? 2u : 0u), UIntPtr.Zero); }

    [STAThread]
    // Whoever holds the clipboard has to answer when the next app wants it, so the orders are read on the side.
    static void Main() {
        SetProcessDPIAware();
        using (var here = new Form { ShowInTaskbar = false, FormBorderStyle = FormBorderStyle.None, Opacity = 0, Size = new Size(1, 1) }) {
            IntPtr _ = here.Handle;
            var ears = new Thread(() => { for (string line; (line = Console.ReadLine()) != null;) { string one = line; here.Invoke((Action)(() => Obey(one))); } here.Invoke((Action)Application.ExitThread); });
            ears.IsBackground = true;
            ears.Start();
            Application.Run();
        }
    }

    static void Obey(string line) {
        {
            string[] said = line.Split(new[] { ' ' }, 2);
            string answer = "ok";
            try {
                switch (said[0]) {
                    case "down": Key(byte.Parse(said[1]), false); break;
                    case "up": Key(byte.Parse(said[1]), true); break;
                    case "copy": Clipboard.SetText(said[1]); break;
                    case "paste": answer = Clipboard.GetText(); break;
                    // Windows only lets a window come forward right after a key.
                    case "front": Key(0x12, false); answer = SetForegroundWindow(FindWindow(null, said[1])).ToString(); Key(0x12, true); break;
                    case "picture":
                        Rectangle all = Screen.PrimaryScreen.Bounds;
                        using (var image = new Bitmap(all.Width, all.Height)) { using (Graphics g = Graphics.FromImage(image)) g.CopyFromScreen(all.Location, Point.Empty, all.Size); image.Save(said[1]); }
                        break;
                }
            } catch (Exception e) { answer = "failed: " + e.Message.Replace('\n', ' ').Replace('\r', ' '); }
            Console.WriteLine(answer);
            Console.Out.Flush();
        }
    }
}
