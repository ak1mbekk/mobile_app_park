package by.animalpark.mapmodule;

import com.getcapacitor.BridgeActivity;

final class VisitorPlugins {
    static void register(BridgeActivity activity) {
        activity.registerPlugin(ParkStickersPlugin.class);
        activity.registerPlugin(ParkARPlugin.class);
    }
}
