package lab;

import java.awt.*;
import java.lang.reflect.*;
import java.util.ArrayList;
import java.util.List;
import java.util.function.Predicate;
import javax.swing.*;
import net.runelite.client.plugins.Plugin;
import net.runelite.client.plugins.PluginDescriptor;
import net.runelite.client.ui.ColorScheme;

// RuneLite's configuration panel and rows are package-private in 1.13.1.
// Use their original classes, substituting local controls for desktop services.
final class Sidebar extends JPanel {
    private final JLabel stats = new JLabel();
    private String failure;
    void error(String message) { failure = message; if (message != null) stats.setText(message); }
    private final JPanel panel;
    private final List<JPanel> entries = new ArrayList<>();
    private final Method refresh;

    private static Object create(String name, Object... args) throws Exception {
        Class<?> type = Class.forName("net.runelite.client.plugins.config." + name);
        for (Constructor<?> c : type.getDeclaredConstructors()) {
            if (c.getParameterCount() != args.length) continue;
            c.setAccessible(true);
            return c.newInstance(args);
        }
        throw new NoSuchMethodException(name);
    }

    private static Field field(Object obj, String name) throws Exception {
        Field f = obj.getClass().getDeclaredField(name);
        f.setAccessible(true);
        return f;
    }

    Sidebar(PluginHost host) throws Exception {
        super(new BorderLayout());
        setBackground(ColorScheme.DARK_GRAY_COLOR);
        UIManager.put("Label.foreground", Color.WHITE);
        UIManager.put("TextField.foreground", Color.WHITE);
        UIManager.put("TextField.caretForeground", Color.WHITE);
        UIManager.put("Panel.background", ColorScheme.DARK_GRAY_COLOR);
        panel = (JPanel)create("PluginListPanel", host.config, host.manager, null, host.bus, null);
        field(panel, "pluginList").set(panel, entries);
        refresh = panel.getClass().getDeclaredMethod("onSearchBarChanged");
        refresh.setAccessible(true);
        JLabel title = new JLabel("Configuration");
        title.setFont(new Font("SansSerif", Font.PLAIN, 17));
        title.setBorder(BorderFactory.createEmptyBorder(16,10,4,10));
        add(title, BorderLayout.NORTH);
        add(panel);
        stats.setForeground(Color.WHITE);
        stats.setBorder(BorderFactory.createEmptyBorder(12,10,12,10));
        add(stats, BorderLayout.SOUTH);
    }

    private static JToggleButton button(JPanel row, String name) throws Exception {
        JToggleButton b = (JToggleButton)field(row,name).get(row);
        for (var listener : b.getActionListeners()) b.removeActionListener(listener);
        b.setBorderPainted(false);
        b.setOpaque(false);
        b.setContentAreaFilled(false);
        return b;
    }

    private void sort() {
        entries.sort(java.util.Comparator.comparingInt(row -> (int)row.getClientProperty("order")));
        try {
            refresh.invoke(panel);
            panel.repaint();
        } catch (ReflectiveOperationException e) {
            throw new IllegalStateException(e);
        }
    }

    JToggleButton entry(Plugin plugin, boolean active, Predicate<Boolean> select) throws Exception {
        var descriptor = plugin.getClass().getAnnotation(PluginDescriptor.class);
        Object config = create("PluginConfigurationDescriptor", descriptor.name(), descriptor.description(),
            descriptor.tags(), plugin, null, null, List.of());
        JPanel row = (JPanel)create("PluginListItem", panel, config);
        JToggleButton toggle = button(row, "onOffToggle");
        toggle.setSelected(active);
        toggle.addActionListener(e -> toggle.setSelected(select.test(toggle.isSelected())));
        JToggleButton pin = button(row, "pinButton");
        int index = entries.size();
        row.putClientProperty("order", index);
        pin.addActionListener(e -> {
            row.putClientProperty("order", pin.isSelected() ? index - entries.size() : index);
            sort();
        });
        entries.add(row);
        sort();
        return toggle;
    }

    void updateStats(int tick, int hp) {
        if (failure == null) stats.setText("Tick  " + tick + "     /     HP  " + hp);
    }
}
