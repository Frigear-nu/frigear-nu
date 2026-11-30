package nu.frigear.sysgear;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // The app's own plugin (the SMS gateway), registered before the bridge starts.
        registerPlugin(SysgearSmsPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
