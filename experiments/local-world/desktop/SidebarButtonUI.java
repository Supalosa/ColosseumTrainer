import java.awt.KeyboardFocusManager;
import java.awt.event.MouseEvent;
import javax.swing.AbstractButton;
import javax.swing.JComponent;
import javax.swing.SwingUtilities;
import javax.swing.plaf.ComponentUI;
import javax.swing.plaf.basic.BasicButtonListener;
import javax.swing.plaf.basic.BasicButtonUI;
import javax.swing.text.JTextComponent;

/** Use Swing's button implementation with RuneLite's existing actions. */
public final class SidebarButtonUI extends BasicButtonUI {
    public static ComponentUI createUI(JComponent component) {
        return new SidebarButtonUI();
    }

    // Swing's basic delegates don't apply RuneLite's FlatLaf icon style.
    // Leave stars, gears and switches on the same background as the label.
    static void styleIcon(AbstractButton button) {
        if (button.getIcon() != null && button.getText() == null) {
            button.setContentAreaFilled(false);
            button.setBorderPainted(false);
        }
    }

    @Override protected void installDefaults(AbstractButton button) {
        super.installDefaults(button);
        styleIcon(button);
    }

    @Override protected BasicButtonListener createButtonListener(AbstractButton button) {
        return new BasicButtonListener(button) {
            @Override public void mouseReleased(MouseEvent event) {
                // A fast click can hide the search field before the press's
                // focus change runs. CheerpJ then tries to position its input
                // window over a field that is no longer on screen.
                var focus = KeyboardFocusManager.getCurrentKeyboardFocusManager().getFocusOwner();
                if (focus instanceof JTextComponent && button.getIcon() != null) {
                    SwingUtilities.invokeLater(() -> super.mouseReleased(event));
                } else {
                    super.mouseReleased(event);
                }
            }
        };
    }
}
