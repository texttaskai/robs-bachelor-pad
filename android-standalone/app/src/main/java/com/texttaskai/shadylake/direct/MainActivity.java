package com.texttaskai.shadylake.direct;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Real standalone tablet wall. No bridge, host IP, Linux process or browser.
 * Requires only the owner's VeSync email/password. Never stores credentials.
 */
public final class MainActivity extends Activity {
    private static final int FOREST = Color.rgb(17, 37, 30);
    private static final int PANEL = Color.rgb(31, 52, 42);
    private static final int IVORY = Color.rgb(245, 232, 202);
    private static final int GOLD = Color.rgb(220, 177, 104);
    private static final int GREEN = Color.rgb(111, 224, 165);
    private static final int AMBER = Color.rgb(255, 183, 112);
    private static final int RED = Color.rgb(248, 125, 109);
    private static final int MUTED = Color.rgb(169, 186, 174);
    private static final int DARK = Color.rgb(13, 27, 23);

    private final Handler ui = new Handler(Looper.getMainLooper());
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private final VeSyncClient cloud = new VeSyncClient();
    private final List<Button> speeds = new ArrayList<>();
    private final List<VeSyncClient.Device> devices = new ArrayList<>();
    private VeSyncClient.Status lastState;
    private TextView status, feedback, filter, unit, timeIndicator;
    private Button power, sleep, selectDevice, reconnect;
    private boolean busy;
    private boolean loggedIn;
    private boolean resumed;
    private final Runnable ticker = new Runnable() {
        @Override public void run() {
            if (!resumed || !loggedIn) return;
            if (!busy) refresh();
            ui.postDelayed(this, 12000);
        }
    };

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        getWindow().setStatusBarColor(DARK);
        getWindow().setNavigationBarColor(DARK);
        showSignIn("");
    }

    private int dp(float n) { return Math.round(n * getResources().getDisplayMetrics().density); }

    private GradientDrawable background(int color, float corners, int stroke) {
        GradientDrawable d = new GradientDrawable();
        d.setColor(color);
        d.setCornerRadius(dp(corners));
        if (stroke != 0) d.setStroke(dp(1), stroke);
        return d;
    }

    private TextView label(String value, int size, int color, boolean strong) {
        TextView v = new TextView(this);
        v.setText(value);
        v.setTextColor(color);
        v.setTextSize(size);
        v.setTypeface(Typeface.create("monospace", strong ? Typeface.BOLD : Typeface.NORMAL));
        v.setGravity(Gravity.CENTER_VERTICAL);
        return v;
    }

    private LinearLayout vertical() {
        LinearLayout l = new LinearLayout(this);
        l.setOrientation(LinearLayout.VERTICAL);
        return l;
    }

    private LinearLayout horizontal() {
        LinearLayout l = new LinearLayout(this);
        l.setOrientation(LinearLayout.HORIZONTAL);
        l.setGravity(Gravity.CENTER_VERTICAL);
        return l;
    }

    private LinearLayout.LayoutParams box(int width, int height, int margin) {
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(width, height);
        p.setMargins(dp(margin), dp(margin), dp(margin), dp(margin));
        return p;
    }

    private LinearLayout root() {
        LinearLayout body = vertical();
        body.setPadding(dp(20), dp(15), dp(20), dp(18));
        body.setBackgroundColor(FOREST);
        LinearLayout.LayoutParams fill = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT);
        body.setLayoutParams(fill);
        return body;
    }

    private void addHeader(LinearLayout target, String subheading) {
        LinearLayout header = horizontal();
        LinearLayout text = vertical();
        text.addView(label("SHADY LAKE  /  GE STEREO EDITION", 23, IVORY, true));
        TextView sub = label(subheading, 12, GOLD, true);
        sub.setPadding(0, dp(5), 0, 0);
        text.addView(sub);
        header.addView(text, new LinearLayout.LayoutParams(0,
            ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        TextView mark = label("TEXTTASKAI", 12, MUTED, true);
        mark.setGravity(Gravity.RIGHT);
        header.addView(mark);
        target.addView(header);
        View line = new View(this);
        line.setBackgroundColor(GOLD);
        target.addView(line, box(ViewGroup.LayoutParams.MATCH_PARENT, dp(2), 0));
    }

    private Button button(String labelText, int color) {
        Button b = new Button(this);
        b.setAllCaps(false);
        b.setText(labelText);
        b.setTextSize(16);
        b.setTextColor(IVORY);
        b.setTypeface(Typeface.create("monospace", Typeface.BOLD));
        b.setBackground(background(color, 12, GOLD));
        b.setMinHeight(dp(58));
        b.setPadding(dp(12), dp(8), dp(12), dp(8));
        return b;
    }

    private EditText entry(String hint, int type) {
        EditText e = new EditText(this);
        e.setTextColor(IVORY);
        e.setHintTextColor(MUTED);
        e.setTextSize(17);
        e.setSingleLine(true);
        e.setHint(hint);
        e.setInputType(type);
        e.setPadding(dp(12), dp(7), dp(12), dp(7));
        e.setBackground(background(PANEL, 7, GOLD));
        return e;
    }

    private void showSignIn(String problem) {
        loggedIn = false;
        busy = false;
        lastState = null;
        ui.removeCallbacks(ticker);
        LinearLayout body = root();
        addHeader(body, "STANDALONE ANDROID   /   CORE 200S CLOUD CONTROL");

        LinearLayout content = vertical();
        content.setPadding(dp(24), dp(22), dp(24), dp(20));
        content.setBackground(background(PANEL, 12, GOLD));
        content.addView(label("DIRECT CONNECTION", 24, IVORY, true));
        TextView desc = label("No Chromebook. No Linux. No local IP address.\n" +
            "Enter the same VeSync credentials you use in the Levoit app.", 15, MUTED, false);
        desc.setPadding(0, dp(12), 0, dp(16));
        content.addView(desc);
        final EditText email = entry("VeSync email address",
            InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS);
        final EditText password = entry("VeSync password",
            InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        content.addView(email, box(ViewGroup.LayoutParams.MATCH_PARENT, dp(54), 4));
        content.addView(password, box(ViewGroup.LayoutParams.MATCH_PARENT, dp(54), 4));
        TextView error = label(problem, 14, RED, false);
        error.setPadding(dp(4), dp(5), dp(4), dp(8));
        content.addView(error);

        Button signIn = button("SIGN IN TO VESYNC", FOREST);
        content.addView(signIn, box(ViewGroup.LayoutParams.MATCH_PARENT, dp(62), 4));
        signIn.setOnClickListener(v -> {
            String mail = email.getText().toString().trim();
            String secret = password.getText().toString();
            if (mail.isEmpty() || secret.isEmpty()) {
                error.setText("Enter your VeSync email and password.");
                return;
            }
            signIn.setEnabled(false);
            signIn.setText("CONNECTING...");
            error.setText("Contacting VeSync securely...");
            io.execute(() -> {
                try {
                    cloud.login(mail, secret);
                    List<VeSyncClient.Device> detected = cloud.devices();
                    VeSyncClient.Status first = cloud.read();
                    runOnUiThread(() -> {
                        password.setText("");
                        devices.clear();
                        devices.addAll(detected);
                        lastState = first;
                        loggedIn = true;
                        showConsole();
                        ui.removeCallbacks(ticker);
                        if (resumed) ui.postDelayed(ticker, 12000);
                    });
                } catch (Exception ex) {
                    String message = safeError(ex);
                    runOnUiThread(() -> {
                        password.setText("");
                        signIn.setEnabled(true);
                        signIn.setText("SIGN IN TO VESYNC");
                        error.setText(message);
                    });
                }
            });
        });

        body.addView(content, box(ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT, 5));
        TextView foot = label("Credentials remain in app memory for this session only. " +
            "Commands use HTTPS to VeSync. The controls never display an unverified power state.",
            12, MUTED, false);
        foot.setPadding(dp(10), dp(16), dp(10), dp(10));
        body.addView(foot);
        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        scroll.addView(body);
        setContentView(scroll);
    }

    private void showConsole() {
        LinearLayout body = root();
        addHeader(body, "STANDALONE 1.0  /  CORE 200S   /   VESYNC");

        LinearLayout readout = vertical();
        readout.setPadding(dp(20), dp(13), dp(20), dp(14));
        readout.setBackground(background(DARK, 12, GOLD));
        LinearLayout top = horizontal();
        unit = label("CORE 200S", 18, IVORY, true);
        top.addView(unit, new LinearLayout.LayoutParams(0,
            ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        selectDevice = button("DEVICE", PANEL);
        selectDevice.setTextSize(12);
        top.addView(selectDevice, box(dp(110), dp(44), 2));
        selectDevice.setVisibility(devices.size() > 1 ? View.VISIBLE : View.GONE);
        selectDevice.setOnClickListener(v -> {
            if (busy) return;
            String[] names = new String[devices.size()];
            for (int i = 0; i < devices.size(); i++) names[i] = devices.get(i).name;
            new AlertDialog.Builder(this).setTitle("Choose Core 200S")
                .setItems(names, (dialog, which) -> {
                    cloud.select(devices.get(which));
                    lastState = null;
                    renderState();
                    refresh();
                }).show();
        });
        readout.addView(top);
        status = label("CONTACTING DEVICE...", 24, AMBER, true);
        status.setPadding(0, dp(10), 0, dp(4));
        readout.addView(status);
        filter = label("FILTER —", 13, MUTED, true);
        readout.addView(filter);
        feedback = label("Cloud state only. Tap a control to send a command.", 12, MUTED, false);
        feedback.setPadding(0, dp(8), 0, 0);
        readout.addView(feedback);
        body.addView(readout, box(ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT, 3));

        LinearLayout controls = horizontal();
        controls.setPadding(0, dp(7), 0, dp(6));

        LinearLayout left = vertical();
        left.setPadding(dp(6), dp(7), dp(6), dp(7));
        left.addView(label("AMPLIFIER  /  POWER", 13, GOLD, true));
        power = button("POWER LOCKED", PANEL);
        power.setTextSize(23);
        left.addView(power, box(ViewGroup.LayoutParams.MATCH_PARENT, dp(95), 0));
        power.setOnClickListener(v -> {
            if (lastState == null || busy) return;
            send("power", null);
        });
        controls.addView(left, new LinearLayout.LayoutParams(0,
            ViewGroup.LayoutParams.WRAP_CONTENT, 1.3f));

        LinearLayout right = vertical();
        right.setPadding(dp(10), dp(7), dp(2), dp(7));
        right.addView(label("FAN SELECTOR   /   LIVE READBACK", 13, GOLD, true));
        LinearLayout presets = horizontal();
        speeds.clear();
        for (int level = 1; level <= 3; level++) {
            final int selected = level;
            Button b = button("FAN " + level, PANEL);
            speeds.add(b);
            presets.addView(b, new LinearLayout.LayoutParams(0, dp(71), 1));
            LinearLayout.LayoutParams p = (LinearLayout.LayoutParams) b.getLayoutParams();
            p.setMargins(dp(3), dp(6), dp(3), dp(6));
            b.setLayoutParams(p);
            b.setOnClickListener(v -> send("speed", selected));
        }
        sleep = button("SLEEP", PANEL);
        presets.addView(sleep, new LinearLayout.LayoutParams(0, dp(71), 1.08f));
        LinearLayout.LayoutParams sl = (LinearLayout.LayoutParams) sleep.getLayoutParams();
        sl.setMargins(dp(3), dp(6), dp(3), dp(6));
        sleep.setLayoutParams(sl);
        sleep.setOnClickListener(v -> send("sleep", null));
        right.addView(presets);
        controls.addView(right, new LinearLayout.LayoutParams(0,
            ViewGroup.LayoutParams.WRAP_CONTENT, 2.9f));
        body.addView(controls);

        LinearLayout bottom = horizontal();
        TextView note = label(
            "INDICATORS FOLLOW FRESH CLOUD READINGS.  NO DEMO CONTROLS.",
            11, MUTED, false);
        bottom.addView(note, new LinearLayout.LayoutParams(0,
            ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        reconnect = button("SIGN OUT", PANEL);
        reconnect.setTextSize(11);
        bottom.addView(reconnect, box(dp(110), dp(45), 1));
        reconnect.setOnClickListener(v -> {
            if (!busy) {
                loggedIn = false;
                cloud.logout();
                showSignIn("");
            }
        });
        body.addView(bottom);

        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        scroll.addView(body);
        setContentView(scroll);
        renderState();
    }

    private String safeError(Exception ex) {
        if (ex instanceof IOException) {
            String msg = ex.getMessage();
            return msg == null ? "VeSync request unavailable" : msg;
        }
        return "VeSync communication unavailable";
    }

    private void renderState() {
        if (status == null || power == null || !loggedIn) return;
        boolean available = lastState != null && !busy;
        boolean on = lastState != null && lastState.power;
        if (lastState == null) {
            status.setText("DEVICE STATE UNKNOWN");
            status.setTextColor(AMBER);
        } else {
            status.setText("CLOUD: " + (on ? "ON" : "OFF") +
                (lastState.fan == null ? "" : "    /    " + lastState.fan.toUpperCase(Locale.US)));
            status.setTextColor(on ? GREEN : AMBER);
        }
        filter.setText("FILTER  " + (lastState == null || lastState.filterPercent == null
            ? "—" : lastState.filterPercent + "%"));
        power.setText(lastState == null ? "POWER LOCKED" : on ? "TURN OFF" : "TURN ON");
        power.setEnabled(available);
        power.setAlpha(available ? 1f : .45f);
        power.setBackground(background(available ? (on ? Color.rgb(99, 53, 49) :
            Color.rgb(43, 99, 73)) : PANEL, 12, available ? GOLD : MUTED));
        for (int i = 0; i < speeds.size(); i++) {
            Button b = speeds.get(i);
            boolean selected = on && "manual".equals(lastState.mode) &&
                (i == 0 ? "Low" : i == 1 ? "Medium" : "High").equals(lastState.fan);
            b.setEnabled(available && on);
            b.setAlpha(available && on ? 1f : .38f);
            b.setBackground(background(selected ? Color.rgb(42, 120, 88) : PANEL,
                12, selected ? GREEN : GOLD));
        }
        if (sleep != null) {
            boolean selected = on && "sleep".equals(lastState.mode);
            sleep.setEnabled(available && on);
            sleep.setAlpha(available && on ? 1f : .38f);
            sleep.setBackground(background(selected ? Color.rgb(42, 120, 88) : PANEL,
                12, selected ? GREEN : GOLD));
        }
    }

    private void refresh() {
        if (!loggedIn || busy) return;
        busy = true;
        renderState();
        io.execute(() -> {
            VeSyncClient.Status state = null;
            String error = null;
            try { state = cloud.read(); }
            catch (Exception ex) { error = safeError(ex); }
            VeSyncClient.Status result = state;
            String message = error;
            runOnUiThread(() -> {
                if (!loggedIn) return;
                lastState = result;
                busy = false;
                feedback.setText(message == null ? "FRESH CLOUD READING" :
                    "CLOUD UNAVAILABLE: " + message);
                feedback.setTextColor(message == null ? MUTED : RED);
                renderState();
            });
        });
    }

    private boolean matches(String kind, boolean wasOn, Integer level, VeSyncClient.Status latest) {
        if (latest == null) return false;
        if ("power".equals(kind)) return latest.power != wasOn;
        if (!latest.power) return false;
        if ("sleep".equals(kind)) return "sleep".equals(latest.mode);
        String target = level == 1 ? "Low" : level == 2 ? "Medium" : "High";
        return "manual".equals(latest.mode) && target.equals(latest.fan);
    }

    private void send(String kind, Integer speed) {
        if (busy || lastState == null) return;
        final boolean expected = lastState.power;
        if (!"power".equals(kind) && !expected) return;
        busy = true;
        feedback.setText("COMMAND SENT ONCE • VERIFYING CLOUD...");
        feedback.setTextColor(GOLD);
        renderState();
        io.execute(() -> {
            boolean acknowledged = false;
            String message = null;
            try {
                acknowledged = cloud.writeOnce(kind, expected, speed);
            } catch (Exception ex) {
                message = safeError(ex);
            }

            VeSyncClient.Status latest = null;
            boolean confirmed = false;
            for (int attempt = 0; attempt < (acknowledged ? 4 : 1); attempt++) {
                try {
                    latest = cloud.read();
                    if (acknowledged && matches(kind, expected, speed, latest)) {
                        confirmed = true;
                        break;
                    }
                } catch (Exception ex) {
                    if (message == null) message = safeError(ex);
                }
                if (acknowledged && attempt < 3) {
                    try { Thread.sleep(1300); }
                    catch (InterruptedException ex) { Thread.currentThread().interrupt(); break; }
                }
            }
            final VeSyncClient.Status result = latest;
            final boolean ok = confirmed;
            final String failure = message;
            runOnUiThread(() -> {
                if (!loggedIn) return;
                lastState = result;
                busy = false;
                feedback.setText(ok
                    ? "CLOUD READBACK MATCHED • CONFIRM DEVICE PHYSICALLY"
                    : "COMMAND NOT CONFIRMED" +
                        (failure == null ? "" : " • " + failure));
                feedback.setTextColor(ok ? GREEN : RED);
                renderState();
            });
        });
    }

    @Override protected void onResume() {
        super.onResume();
        resumed = true;
        ui.removeCallbacks(ticker);
        if (loggedIn) {
            lastState = null;
            refresh();
            ui.postDelayed(ticker, 12000);
        }
    }

    @Override protected void onPause() {
        resumed = false;
        ui.removeCallbacks(ticker);
        super.onPause();
    }

    @Override protected void onDestroy() {
        ui.removeCallbacks(ticker);
        io.shutdownNow();
        cloud.logout();
        super.onDestroy();
    }
}
