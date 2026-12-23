"""A small app to write into, for the test on Linux. It says what it holds in a file."""
import sys
import gi
gi.require_version("Gtk", "3.0")
from gi.repository import Gdk, GLib, Gtk

out, dark = sys.argv[1], "dark" in sys.argv
Gtk.Settings.get_default().set_property("gtk-application-prefer-dark-theme", dark)
ground, ink = ("#161616", "#eee") if dark else ("#fff", "#111")
style = Gtk.CssProvider()
style.load_from_data(f"window, textview, textview text, entry {{ background: {ground}; color: {ink}; caret-color: {ink}; border: 0; box-shadow: none; }} textview, entry {{ font: 21px sans-serif; }} selection {{ background: #888; color: #fff; }}".encode())
Gtk.StyleContext.add_provider_for_screen(Gdk.Screen.get_default(), style, 900)
window = Gtk.Window(title="Notes", default_width=760, default_height=420)
rows = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=14, margin=40)
window.add(rows)
text = Gtk.TextView(wrap_mode=Gtk.WrapMode.WORD)
secret = Gtk.Entry(visibility=False)
secret.set_input_purpose(Gtk.InputPurpose.PASSWORD)
rows.pack_start(text, True, True, 0)
rows.pack_start(secret, False, False, 0)
kept = text.get_buffer()


def tell():
    with open(out, "w") as f:
        f.write(kept.get_text(*kept.get_bounds(), True) + "\0" + secret.get_text())
    return True


GLib.timeout_add(60, tell)
window.connect("destroy", Gtk.main_quit)
window.show_all()
text.grab_focus()
Gtk.main()
