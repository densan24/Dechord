package in.dechord.app;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Tells the page where the on-device proxy is (MediaProxy, started by
 * MainActivity). The page needs it before it boots, so it asks once and patches
 * fetch/XHR with it (app/src/shell/native.ts).
 */
@CapacitorPlugin(name = "DechordProxy")
public class DechordProxyPlugin extends Plugin {

    @PluginMethod
    public void base(PluginCall call) {
        JSObject result = new JSObject();
        result.put("base", "http://127.0.0.1:" + MediaProxy.currentPort());
        call.resolve(result);
    }
}
