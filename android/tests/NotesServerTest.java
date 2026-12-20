package in.miniboard.classroom;

import java.io.IOException;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicLong;

/** JVM integration test. Only binds loopback, never a classroom interface. */
public final class NotesServerTest {
    private static byte[] get(String url, int status) throws Exception {
        HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
        connection.setConnectTimeout(2000);
        connection.setReadTimeout(3000);
        try {
            if (connection.getResponseCode() != status) throw new AssertionError(url);
            return status == 200 ? connection.getInputStream().readAllBytes() : null;
        } finally {
            connection.disconnect();
        }
    }

    public static void main(String[] args) throws Exception {
        byte[] bytes = "%PDF-1.7\nTest\n%%EOF\n".getBytes(StandardCharsets.US_ASCII);
        AtomicLong clock = new AtomicLong(0);
        InetAddress host = InetAddress.getByName("127.0.0.1");
        String font = Files.readString(Path.of("classroom-board/public/assets/inter.css"));
        try (NotesServer server = new NotesServer(host, 0, "Algebra <notes> & गणित", bytes, font, clock::get, 900)) {
            NotesServer.Status start = server.status();
            assert start.remaining == 900 && start.downloads == 0;
            String page = new String(get(start.url, 200), StandardCharsets.UTF_8);
            assert page.contains("Algebra &lt;notes&gt; &amp; गणित");
            assert page.contains("data:font/woff2;base64,") && page.contains("Inter,system-ui");
            String origin = start.url.substring(0, start.url.indexOf("/notes/"));
            for (String path : List.of("/", "/api/notes", "/read", "/docs", "/notes/guess"))
                get(origin + path, 404);

            ExecutorService pool = Executors.newFixedThreadPool(6);
            try {
                List<Callable<byte[]>> jobs = Collections.nCopies(36, () -> get(start.url + "/download", 200));
                for (Future<byte[]> response : pool.invokeAll(jobs))
                    assert Arrays.equals(response.get(), bytes);
                assert server.status().downloads == 36;
            } finally {
                pool.shutdownNow();
            }
            clock.set(60500);
            NotesServer.Status next = server.change(start.session, true);
            assert next.remaining == 840 && next.downloads == 0;
            get(start.url, 404);
            get(start.url + "/download", 404);
            get(next.url, 200);
            try {
                server.change(start.session, false);
                throw new AssertionError("A stale session stopped sharing");
            } catch (IllegalArgumentException expected) {}
            clock.set(900000);
            assert server.status() == null;
            try {
                get(next.url, 200);
                throw new AssertionError("Expired PDF accessible");
            } catch (IOException expected) {}
        }
        try (NotesServer server = new NotesServer(host, 0, "Lesson", bytes, font, clock::get, 60)) {
            server.change(server.status().session, false);
            assert server.status() == null;
        }
        System.out.println("Passed 36 classroom downloads, title escaping, private routes, rotation, stop and expiry.");
    }
}
