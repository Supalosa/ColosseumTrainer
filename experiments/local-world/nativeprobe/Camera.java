import java.awt.*;
import java.awt.event.*;
import java.util.concurrent.atomic.AtomicReference;

// Client perspective, in 1/128 tile units. The playable floor is flat.
final class Camera extends MouseAdapter {
    private static final double RAD = Math.PI / 1024;
    final AtomicReference<String> click = new AtomicReference<>("");
    private volatile int pitch = 225, yaw = 0, distance = 1950;
    private int lastX, lastY;
    private Canvas canvas;
    private volatile Projection shown;

    static final class Projection {
        final int x, y, width, height, pitch, yaw, distance, zoom;
        final double cos, sin, elevation, slope;

        Projection(Camera camera, int x, int y, int zoom) {
            this.x = x;
            this.y = y;
            this.zoom = zoom;
            width = camera.canvas.getWidth();
            height = camera.canvas.getHeight();
            yaw = camera.yaw;
            pitch = camera.pitch;
            distance = camera.distance;
            cos = Math.cos(yaw * RAD);
            sin = Math.sin(yaw * RAD);
            elevation = Math.cos(pitch * RAD);
            slope = Math.sin(pitch * RAD);
        }

        Point project(int east, int north, int up) {
            double dx = east - x, dy = north - y;
            double horizontal = dx*cos + dy*sin, forward = dy*cos - dx*sin;
            double depth = distance + forward*elevation - up*slope;
            if (depth < 50) return null;
            return new Point(width/2 + (int)(zoom*horizontal/depth),
                height/2 - (int)(zoom*(forward*slope + up*elevation)/depth));
        }

        Point unproject(int u, int v) {
            double row = v - height/2;
            double divisor = zoom*slope + row*elevation;
            if (divisor < 1) return null;
            double forward = -row*distance/divisor;
            double horizontal = (u-width/2)*(distance + forward*elevation)/zoom;
            return new Point((int)(x + horizontal*cos - forward*sin),
                (int)(y + horizontal*sin + forward*cos));
        }
    }

    Projection bind(Canvas current, int x, int y, int zoom) {
        if (current != canvas) {
            canvas = current;
            canvas.addMouseListener(this);
            canvas.addMouseMotionListener(this);
            canvas.addMouseWheelListener(this);
        }
        return shown = new Projection(this, x, y, zoom);
    }

    public void mousePressed(MouseEvent e) {
        lastX = e.getX();
        lastY = e.getY();
        if (e.getButton() == MouseEvent.BUTTON1 && shown != null) {
            Point p = shown.unproject(lastX,lastY);
            if (p != null) click.set((p.x/128 - 46) + "," + (52 - p.y/128));
        }
    }

    public void mouseDragged(MouseEvent e) {
        if ((e.getModifiersEx() & (MouseEvent.BUTTON2_DOWN_MASK | MouseEvent.BUTTON3_DOWN_MASK)) == 0) return;
        yaw = (yaw + (e.getX()-lastX)*3) & 2047;
        pitch = Math.max(128, Math.min(383, pitch+e.getY()-lastY));
        lastX = e.getX();
        lastY = e.getY();
    }

    public void mouseWheelMoved(MouseWheelEvent e) {
        distance = Math.max(700, Math.min(4000, distance + e.getWheelRotation()*130));
    }

    String status() { return yaw + "," + pitch + "," + distance; }
}
