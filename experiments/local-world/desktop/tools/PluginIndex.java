import java.util.jar.JarFile;
import net.runelite.client.plugins.Plugin;
import net.runelite.client.plugins.PluginDescriptor;

/** Discover core plugins in the supplied client JAR at build time. */
public final class PluginIndex {
    public static void main(String[] args) throws Exception {
        try (var jar = new JarFile(args[0])) {
            var entries = jar.entries();
            while (entries.hasMoreElements()) {
                String path = entries.nextElement().getName();
                if (!path.startsWith("net/runelite/client/plugins/")
                        || !path.endsWith(".class") || path.contains("$")) continue;
                String name = path.substring(0, path.length() - 6).replace('/', '.');
                Class<?> type = Class.forName(name, false, PluginIndex.class.getClassLoader());
                if (type.getSuperclass() == Plugin.class && type.isAnnotationPresent(PluginDescriptor.class))
                    System.out.println(name);
            }
        }
    }
}
