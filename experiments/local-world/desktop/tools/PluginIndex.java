import java.util.jar.JarFile;
import java.util.*;
import java.nio.file.*;
import net.runelite.client.config.*;
import com.google.gson.Gson;
import net.runelite.client.plugins.Plugin;
import net.runelite.client.plugins.PluginDescriptor;

/** Discover core plugins in the supplied client JAR at build time. */
public final class PluginIndex {
    public static void main(String[] args) throws Exception {
        var catalog = new TreeMap<String,Object>();
        // The trainer forces GPU on and owns these two cache/upload settings.
        var gpu = new TreeMap<String,Object>();
        preferences(net.runelite.client.plugins.gpu.GpuPluginConfig.class, gpu);
        gpu.remove("gpu.numThreads");
        gpu.remove("gpu.expandedMapLoadingChunks");
        catalog.put("GPU",Map.of("mode","lite","keys",gpu));
        var lite = Files.readAllLines(Path.of("desktop/lite-plugins.txt"));
        var combat = Set.of("StretchedModePlugin","ItemStatPlugin","StatusBarsPlugin","BoostsPlugin","AnimationSmoothingPlugin");
        try (var jar = new JarFile(args[0])) {
            var entries = jar.entries();
            while (entries.hasMoreElements()) {
                String path = entries.nextElement().getName();
                if (!path.startsWith("net/runelite/client/plugins/")
                        || !path.endsWith(".class") || path.contains("$")) continue;
                String name = path.substring(0, path.length() - 6).replace('/', '.');
                Class<?> type = Class.forName(name, false, PluginIndex.class.getClassLoader());
                if (type.getSuperclass() == Plugin.class && type.isAnnotationPresent(PluginDescriptor.class))
                {
                    System.out.println(name);
                    var descriptor = type.getAnnotation(PluginDescriptor.class);
                    String simple = type.getSimpleName();
                    if (descriptor.hidden() || descriptor.developerPlugin() || simple.equals("GpuPlugin")
                            || simple.equals("ConfigPlugin") || simple.equals("NotesPlugin")) continue;
                    String toggle = descriptor.configName().isEmpty() ? simple : descriptor.configName();
                    var keys = new TreeMap<String,Object>();
                    keys.put("runelite." + toggle.toLowerCase(Locale.ROOT), "boolean");
                    // Only public preferences, never arbitrary group data, secrets or account keys.
                    String config = name.replaceFirst("Plugin$", "Config");
                    if (jar.getEntry(config.replace('.', '/') + ".class") != null)
                        preferences(Class.forName(config, false, PluginIndex.class.getClassLoader()), keys);
                    catalog.put(descriptor.name(), Map.of("keys",keys,"mode",
                        lite.contains(name) ? "lite" : combat.contains(simple) ? "combat" : "full"));
                }
            }
        }
        Files.writeString(Path.of(args[1]),new Gson().toJson(catalog));
    }

    private static void preferences(Class<?> config, Map<String,Object> keys) {
        var group = config.getAnnotation(ConfigGroup.class);
        if (group == null || group.value().equals("runelite")) return;
        for (var method : config.getDeclaredMethods()) {
            var item = method.getAnnotation(ConfigItem.class);
            if (item == null || item.hidden() || item.secret() || !item.warning().isEmpty()) continue;
            Class<?> type = method.getReturnType();
            String key = group.value() + "." + item.keyName();
            if (type.isEnum()) {
                var options = new ArrayList<String>();
                for (var field : type.getDeclaredFields()) if (field.isEnumConstant()) options.add(field.getName());
                keys.put(key,options);
            } else if (type == double.class && item.keyName().equals("borderWidth")) {
                keys.put(key,"borderWidth");
            } else if (type == int.class) {
                var range = method.getAnnotation(Range.class);
                keys.put(key,range == null ? "int" : Map.of("min",range.min(),"max",range.max()));
            } else if (type == boolean.class || type == java.awt.Color.class || type == Keybind.class
                    || type == ModifierlessKeybind.class) keys.put(key,type.getSimpleName());
        }
    }
}
