package com.marknotton.masterbaiter;

import android.content.Intent;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Receives text shared to the app from the Android share sheet. */
@CapacitorPlugin(name = "ShareIntent")
public class ShareIntentPlugin extends Plugin {

    private String pending = null;

    @Override
    public void load() {
        capture(getActivity().getIntent());
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        if (capture(intent)) {
            JSObject data = new JSObject();
            data.put("text", pending);
            pending = null;
            notifyListeners("shared", data, true);
        }
    }

    @PluginMethod
    public void getPending(PluginCall call) {
        JSObject res = new JSObject();
        res.put("text", pending);
        pending = null;
        call.resolve(res);
    }

    private boolean capture(Intent intent) {
        if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction())) return false;
        String text = intent.getStringExtra(Intent.EXTRA_TEXT);
        // Consume the intent so a recreated activity doesn't replay the share
        intent.setAction(Intent.ACTION_MAIN);
        if (text == null || text.isEmpty()) return false;
        pending = text;
        return true;
    }
}
