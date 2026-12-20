package in.miniboard.classroom;

import android.net.*;
import android.os.SystemClock;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.stream.Collectors;
import org.json.*;

/** Serial handler for the Android side of the WebMessagePort. */
final class BoardActions {
    private final BoardActivity activity;
    private NotesServer notes;
    private byte[] loading;
    private int offset, transfer;
    private long started;

    BoardActions(BoardActivity activity) {
        this.activity = activity;
    }

    private Map<String, InetAddress> addresses() {
        Map<String, InetAddress> available = new TreeMap<>();
        ConnectivityManager cm = activity.getSystemService(ConnectivityManager.class);
        // Keep Wi-Fi without Internet available even if cellular is the default.
        for (Network network : cm.getAllNetworks()) {
            NetworkCapabilities caps = cm.getNetworkCapabilities(network);
            LinkProperties link = cm.getLinkProperties(network);
            if (caps == null || link == null || !(caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)
                    || caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET))) continue;
            for (LinkAddress address : link.getLinkAddresses()) {
                InetAddress ip = address.getAddress();
                if (ip instanceof Inet4Address && ip.isSiteLocalAddress())
                    available.put(ip.getHostAddress(), ip);
            }
        }
        return available;
    }

    private static Object json(NotesServer.Status status) throws JSONException {
        if (status == null) return JSONObject.NULL;
        return new JSONObject().put("url", status.url).put("title", status.title)
                .put("session", status.session).put("remaining", status.remaining)
                .put("downloads", status.downloads);
    }

    String handle(String request) {
        JSONObject reply = new JSONObject();
        try {
            JSONObject call = new JSONObject(request);
            reply.put("id", call.getInt("id"));
            try {
                reply.put("result", dispatch(call));
            } catch (IllegalArgumentException error) {
                reply.put("error", error.getMessage());
            } catch (IOException | SecurityException error) {
                reply.put("error", "Cannot share on this network. Check Wi-Fi and port 8765.");
            }
        } catch (JSONException bad) {
            return "{\"error\":\"Invalid Android request.\"}";
        }
        return reply.toString();
    }

    private Object dispatch(JSONObject call) throws JSONException, IOException {
        String action = call.getString("action");
        if (notes != null && notes.status() == null) notes = null;
        if (loading != null && SystemClock.elapsedRealtime() - started > 60000) loading = null;
        switch (action) {
            case "status":
                return new JSONObject().put("addresses", new JSONArray(addresses().keySet()))
                        .put("active", notes == null ? JSONObject.NULL : json(notes.status()));
            case "renew":
            case "stop":
                if (notes == null) throw new IllegalArgumentException("The PDF has expired.");
                return json(notes.change(call.getString("session"), action.equals("renew")));
            case "begin":
                int size = call.getInt("size");
                if (size <= 0 || size > NotesServer.MAX_BYTES)
                    throw new IllegalArgumentException("On Android, export up to 25 MB at a time.");
                if (loading != null) throw new IllegalArgumentException("Another export is in progress.");
                started = SystemClock.elapsedRealtime();
                loading = new byte[size];
                offset = 0;
                return ++transfer;
        }
        if (loading == null || call.getInt("transfer") != transfer)
            throw new IllegalArgumentException("The export was interrupted. Try again.");
        if (action.equals("chunk")) {
            byte[] chunk = Base64.getDecoder().decode(call.getString("data"));
            if (chunk.length > loading.length - offset) throw new IllegalArgumentException("Invalid file size.");
            System.arraycopy(chunk, 0, loading, offset, chunk.length);
            offset += chunk.length;
            return true;
        }
        byte[] file = loading;
        loading = null;
        if (action.equals("cancel")) return true;
        if (offset != file.length) throw new IllegalArgumentException("The export is incomplete.");
        if (action.equals("save")) {
            String type = call.getString("type");
            String name = call.getString("name").replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "-");
            if (!(type.equals("application/pdf") && name.endsWith(".pdf"))
                    && !(type.equals("application/json") && name.endsWith(".json")))
                throw new IllegalArgumentException("Choose a PDF or JSON file.");
            activity.save(name, type, file);
            return true;
        }
        if (!action.equals("share")) throw new IllegalArgumentException("Unknown command.");
        if (notes != null) throw new IllegalArgumentException("Stop the existing share first.");
        InetAddress address = addresses().get(call.getString("address"));
        if (address == null) throw new IllegalArgumentException("Reconnect to the classroom Wi-Fi.");
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(
                activity.getAssets().open("assets/inter.css"), StandardCharsets.UTF_8))) {
            notes = new NotesServer(address, 8765, call.getString("title"), file,
                    reader.lines().collect(Collectors.joining("\n")), SystemClock::elapsedRealtime, 15 * 60);
        }
        return json(notes.status());
    }

    void close() {
        if (notes != null) notes.close();
        loading = null;
    }
}
