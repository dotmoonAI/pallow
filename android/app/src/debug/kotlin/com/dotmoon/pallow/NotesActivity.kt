package com.dotmoon.pallow

import android.app.Activity
import android.os.Bundle
import android.text.Editable
import android.text.InputType
import android.text.TextWatcher
import android.view.Gravity
import android.view.WindowInsets
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView

/** A chat to write into, for the test. It keeps what it holds in a file. */
class NotesActivity : Activity() {
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        val pad = (16 * resources.displayMetrics.density).toInt()
        val chat = EditText(this).apply { hint = "Message"; textSize = 18f; inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_MULTI_LINE or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS; contentDescription = "chat" }
        val secret = EditText(this).apply { hint = "Password"; textSize = 18f; inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD; contentDescription = "secret" }
        val keep = object : TextWatcher {
            override fun afterTextChanged(s: Editable?) = openFileOutput("notes", MODE_PRIVATE).use { it.write("${chat.text}\u0000${secret.text}".toByteArray()) }
            override fun beforeTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
            override fun onTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
        }
        chat.addTextChangedListener(keep); secret.addTextChangedListener(keep)
        chat.setText("")
        setContentView(LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.BOTTOM
            addView(secret); addView(TextView(context).apply { text = "Sam\n\nWhen should we meet?"; textSize = 18f; gravity = Gravity.BOTTOM; setPadding(0, 0, 0, pad) }, LinearLayout.LayoutParams(-1, 0, 1f)); addView(chat)
            setOnApplyWindowInsetsListener { v, i -> val b = i.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.ime()); v.setPadding(pad, b.top + pad * 4, pad, b.bottom + pad / 2); WindowInsets.CONSUMED }
        })
    }
}
