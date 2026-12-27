package in.miniboard.classroom;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.concurrent.*;
import java.util.function.LongSupplier;

/** One immutable PDF, a small fixed set of download workers, and two GET routes. */
final class NotesServer implements AutoCloseable {
    static final int MAX_BYTES = 25 * 1024 * 1024;
    private final SecureRandom random = new SecureRandom();
    private final LongSupplier clock;
    private final long deadline;
    private final ServerSocket listener;
    private final ThreadPoolExecutor clients = new ThreadPoolExecutor(0, 12, 10,
            TimeUnit.SECONDS, new SynchronousQueue<>());
    private final ScheduledThreadPoolExecutor timer = new ScheduledThreadPoolExecutor(1);
    private final ScheduledFuture<?> expiry;
    private final String title, fontCss;
    private byte[] pdf;
    private String path, session;
    private int downloads;

    static final class Status {
        final String url, session, title;
        final int remaining, downloads;
        Status(String url, String session, String title, int remaining, int downloads) {
            this.url = url;
            this.session = session;
            this.title = title;
            this.remaining = remaining;
            this.downloads = downloads;
        }
    }

    NotesServer(InetAddress address, int port, String title, byte[] data, String fontCss,
                LongSupplier clock, int seconds) throws IOException {
        if (title.isEmpty() || title.length() > 80 || title.codePoints().anyMatch(Character::isISOControl))
            throw new IllegalArgumentException("Use a title of 1 to 80 characters.");
        if (data.length < 10 || data.length > MAX_BYTES ||
                !new String(data, 0, 5, StandardCharsets.US_ASCII).equals("%PDF-") ||
                !new String(data, Math.max(0, data.length - 1024), Math.min(data.length, 1024),
                        StandardCharsets.US_ASCII).contains("%%EOF"))
            throw new IllegalArgumentException("Choose a complete PDF up to 25 MB.");
        this.title = title;
        this.fontCss = fontCss;
        this.pdf = data;
        this.clock = clock;
        deadline = clock.getAsLong() + seconds * 1000L;
        listener = new ServerSocket(port, 64, address);
        rotate();
        timer.setRemoveOnCancelPolicy(true);
        expiry = timer.schedule(this::close, seconds, TimeUnit.SECONDS);
        new Thread(this::accept, "Class notes").start();
    }

    private String token() {
        byte[] bytes = new byte[18];
        random.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    private void rotate() {
        session = token();
        path = "/notes/" + token();
        downloads = 0;
    }

    synchronized Status status() {
        long left = deadline - clock.getAsLong();
        if (left <= 0) close();
        if (pdf == null) return null;
        return new Status("http://" + listener.getInetAddress().getHostAddress() + ":"
                + listener.getLocalPort() + path, session, title, (int) ((left + 999) / 1000), downloads);
    }

    synchronized Status change(String expected, boolean renew) {
        if (status() == null || !session.equals(expected))
            throw new IllegalArgumentException("The shared PDF changed or expired.");
        if (!renew) {
            close();
            return null;
        }
        rotate();
        return status();
    }

    @Override public synchronized void close() {
        if (pdf == null) return;
        pdf = null;
        try { listener.close(); } catch (IOException ignored) {}
        clients.shutdown();
        expiry.cancel(false);
        // Preserve the socket timeouts of downloads already in progress.
        timer.shutdown();
    }

    private void accept() {
        while (!listener.isClosed()) {
            try {
                Socket socket = listener.accept();
                try {
                    clients.execute(() -> serve(socket));
                } catch (RejectedExecutionException full) {
                    socket.close();
                }
            } catch (IOException failed) {
                close();
            }
        }
    }

    private String page(String link, int size) {
        String safe = title.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;");
        return "<!doctype html><html lang=en><meta charset=utf-8>"
                + "<meta name=viewport content='width=device-width, initial-scale=1'>"
                + "<title>" + safe + " · Mini-Board</title>"
                + "<style>" + fontCss
                + "body{background:#eff5fc;color:#081e3e;font:16px/1.5 Inter,system-ui,sans-serif;"
                + "display:grid;min-height:95vh;place-items:center}main{max-width:390px;width:82%;"
                + "background:white;padding:24px;border-radius:18px}strong{color:#1d5fd1}h1{overflow-wrap:anywhere;"
                + "line-height:1.2}a{display:block;text-align:center;padding:14px;color:white;"
                + "background:#1d5fd1;text-decoration:none;border-radius:10px}p{color:#475a72}</style>"
                + "<main><strong>Mini-Board &nbsp; / &nbsp; Class notes</strong><h1>" + safe
                + "</h1><a download href='" + link + "/download'>Download PDF · " + ((size + 1023) / 1024)
                + " KB</a><p>Save a copy before your teacher stops sharing. You can read it offline.</p></main>";
    }

    private static String readRequest(Socket socket) throws IOException {
        InputStream in = new BufferedInputStream(socket.getInputStream());
        StringBuilder first = new StringBuilder();
        int line = 0, count = 0;
        long end = System.nanoTime() + TimeUnit.SECONDS.toNanos(6);
        for (int i = 0; i < 16384 && System.nanoTime() < end; i++) {
            int c = in.read();
            if (c < 0) break;
            if (c == '\r') continue;
            if (c == '\n') {
                if (count == 0) return first.toString();
                line++;
                count = 0;
            } else {
                if (line == 0) first.append((char) c);
                count++;
            }
        }
        return "";
    }

    private void serve(Socket socket) {
        // Also bound writes to a phone that disappears during a transfer.
        ScheduledFuture<?> timeout;
        try {
            timeout = timer.schedule(() -> {
                try { socket.close(); } catch (IOException ignored) {}
            }, 90, TimeUnit.SECONDS);
        } catch (RejectedExecutionException closed) {
            try { socket.close(); } catch (IOException ignored) {}
            return;
        }
        try (Socket client = socket) {
            client.setSoTimeout(5000);
            String[] request = readRequest(client).split(" ");
            String target = request.length == 3 && request[0].equals("GET") ? request[1] : "";
            byte[] content = null;
            String link;
            boolean file;
            synchronized (this) {
                link = path;
                file = target.equals(link + "/download");
                if (status() != null && (file || target.equals(link)))
                    content = file ? pdf : page(link, pdf.length).getBytes(StandardCharsets.UTF_8);
            }
            OutputStream out = client.getOutputStream();
            if (content == null) {
                out.write("HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
                        .getBytes(StandardCharsets.US_ASCII));
                return;
            }
            String type = file ? "application/pdf\r\nContent-Disposition: attachment; filename=\"class-notes.pdf\"; "
                    + "filename*=UTF-8''" + URLEncoder.encode(title, "UTF-8").replace("+", "%20") + ".pdf"
                    : "text/html; charset=utf-8";
            String headers = "HTTP/1.1 200 OK\r\nContent-Type: " + type
                    + "\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\n"
                    + "Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; font-src data:; frame-ancestors 'none'\r\n"
                    + "Referrer-Policy: no-referrer\r\nConnection: close\r\nContent-Length: " + content.length + "\r\n\r\n";
            out.write(headers.getBytes(StandardCharsets.US_ASCII));
            out.write(content);
            out.flush();
            synchronized (this) {
                if (file && link.equals(path)) downloads++;
            }
        } catch (IOException ignored) {
            // Student closed the connection. Do not log the QR link.
        } finally {
            timeout.cancel(false);
        }
    }
}
