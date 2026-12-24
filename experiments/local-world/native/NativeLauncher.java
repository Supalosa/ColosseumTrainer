import net.runelite.client.RuneLite;
import net.runelite.client.callback.ClientThread;
import net.runelite.api.Client;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.charset.StandardCharsets;

/** Native JVM host. The Node parent owns the same worker as desktop.html. */
public final class NativeLauncher {
    public static void main(String[] args) {
        try {
            run(args[0], Boolean.getBoolean("fortis.benchmark"));
            System.exit(0);
        } catch (Throwable error) {
            error.printStackTrace();
            System.exit(1);
        }
    }

    private static void run(String cache, boolean benchmark) throws Exception {
        Path home = Path.of(System.getProperty("user.home"), ".fortis-trainer",
                benchmark ? "benchmark" : "desktop");
        Files.createDirectories(home);
        System.setProperty("user.home", home.toString());
        var input = new BufferedReader(new InputStreamReader(System.in, StandardCharsets.US_ASCII));
        var app = new OfflineDesktop();
        app.connect(input.readLine(), input.readLine());
        app.startClient(cache, 0, null);
        var injector = RuneLite.getInjector();
        var game = injector.getInstance(Client.class);
        // The incoming queue is thread-safe. EOF also ends the window if
        // the launcher is interrupted or the worker fails.
        var reader = new Thread(() -> {
            try {
                String frame;
                while ((frame = input.readLine()) != null) app.receive(frame);
            } catch (Exception ex) {
                ex.printStackTrace();
            }
            game.stopNow();
            System.exit(1);
        }, "Local world input");
        reader.setDaemon(true);
        reader.start();
        boolean started = false, sent = false;
        String last = "";
        int samples = 0;
        long deadline = System.nanoTime() + 120_000_000_000L;
        for (;;) {
            String status = app.status();
            if (status.startsWith("Failed")) throw new IllegalStateException(status);
            if (status.startsWith("LOGGED_IN") && status.contains("ready=true")) {
                if (!started) {
                    System.out.println("@worker \"start\"");
                    started = true;
                }
                String command;
                while ((command = app.command()) != null) System.out.println("@worker " + command);
                if (benchmark && !sent && status.contains("controls=true")) {
                    if (Boolean.getBoolean("fortis.uncapped")) {
                        injector.getInstance(ClientThread.class).invokeLater(() -> {
                            game.setUnlockedFps(true);
                            game.setUnlockedFpsTarget(0);
                        });
                    }
                    System.out.println("@worker {\"wave\":10,\"south\":true,\"aggressive\":true}");
                    sent = true;
                }
                String report = FrameTiming.INSTANCE.report;
                // Each window publishes a fresh string, even when rounded times match.
                if (!report.isEmpty() && report != last) {
                    System.out.println("[native] " + status.substring(status.indexOf("wave="),
                            status.indexOf(" animation=")) + " " + status.substring(status.indexOf("npcs="),
                            status.indexOf(" actors=")) + " " + report);
                    samples++;
                }
                last = report;
                if (benchmark && (samples >= 5 || status.contains("phase=dead"))) {
                    if (samples == 0) throw new IllegalStateException("No combat samples");
                    Thread clientThread = game.getClientThread();
                    game.stopNow();
                    clientThread.join(2000);
                    return;
                }
            }
            if ((!started || benchmark) && System.nanoTime() > deadline)
                throw new IllegalStateException("Timed out: " + status);
            Thread.sleep(20);
        }
    }
}
