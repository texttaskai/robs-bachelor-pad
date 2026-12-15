package com.texttaskai.shadylake.direct;

import static org.junit.Assert.*;

import java.net.ServerSocket;
import java.net.Socket;
import java.net.InetAddress;
import java.io.InputStream;
import java.io.ByteArrayOutputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicInteger;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;

/** Exercises real VeSyncClient JSON-over-HTTP behavior against deterministic fake cloud. */
public final class VeSyncClientTest {
    private ServerSocket server;
    private Thread serverThread;
    private VeSyncClient client;
    private volatile boolean power = true;
    private volatile int level = 1;
    private volatile String mode = "manual";
    private final AtomicInteger switches = new AtomicInteger();
    private final AtomicInteger reads = new AtomicInteger();
    private final AtomicInteger speeds = new AtomicInteger();
    private final AtomicInteger sleeps = new AtomicInteger();

    @Before public void start() throws Exception {
        server = new ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"));
        serverThread = new Thread(() -> {
          while (!server.isClosed()) {
            try (Socket socket = server.accept()) {
              socket.setSoTimeout(10000);
              InputStream in = socket.getInputStream();
              ByteArrayOutputStream headerBytes = new ByteArrayOutputStream();
              int ch;
              String head;
              while ((ch = in.read()) >= 0) {
                headerBytes.write(ch);
                head = headerBytes.toString("UTF-8");
                if (head.endsWith("\r\n\r\n")) break;
                if (headerBytes.size() > 32768) throw new java.io.IOException("Header too large");
              }
              head = headerBytes.toString("UTF-8");
              String path = head.split("\r\n")[0].split(" ")[1];
              int size = 0;
              for (String line : head.split("\r\n")) {
                if (line.toLowerCase().startsWith("content-length:")) {
                    size = Integer.parseInt(line.split(":",2)[1].trim());
                }
              }
              byte[] body = in.readNBytes(size);
              JSONObject reply;
              try {
                JSONObject request = new JSONObject(new String(body, StandardCharsets.UTF_8));
                if (path.endsWith("/authByPWDOrOTM")) {
                    assertEquals("authByPWDOrOTM", request.getString("method"));
                    assertEquals("vesyncApp", request.getString("clientType"));
                    assertEquals("5f4dcc3b5aa765d61d8327deb882cf99",
                        request.getString("password")); // MD5 of "password"
                    reply = new JSONObject().put("code",0).put("result",new JSONObject()
                        .put("accountID", "mock-account").put("authorizeCode","mock-code"));
                } else if (path.endsWith("/loginByAuthorizeCode4Vesync")) {
                    assertEquals("mock-code",request.getString("authorizeCode"));
                    reply = new JSONObject().put("code",0).put("result",new JSONObject()
                        .put("accountID","mock-account").put("token","mock-token")
                        .put("countryCode","US"));
                } else if (path.endsWith("/devices")) {
                    assertEquals("mock-token",request.getString("token"));
                    JSONObject device = new JSONObject().put("cid", "mock-cid")
                        .put("configModule","mock-module").put("deviceType","Core200S")
                        .put("deviceName","Bedroom Purifier");
                    reply = new JSONObject().put("code",0).put("result",new JSONObject()
                        .put("list",new JSONArray().put(device)));
                } else if (path.endsWith("/bypassV2")) {
                    assertEquals("mock-cid",request.getString("cid"));
                    assertEquals("mock-module",request.getString("configModule"));
                    JSONObject payload=request.getJSONObject("payload");
                    String action=payload.getString("method");
                    JSONObject data=payload.getJSONObject("data");
                    JSONObject inner = new JSONObject().put("code",0);
                    if (action.equals("getPurifierStatus")) {
                        reads.incrementAndGet();
                        JSONObject report=new JSONObject().put("enabled",power)
                            .put("filter_life",72);
                        // Real OFF devices may remove all inactive mode/level fields.
                        if (power) report.put("level",level).put("mode",mode);
                        inner.put("result",report);
                    } else if (action.equals("setSwitch")) {
                        switches.incrementAndGet();
                        power=data.getBoolean("enabled");
                        if (power) { mode="manual";level=1; }
                        assertEquals(0,data.getInt("id"));
                    } else if (action.equals("setLevel")) {
                        speeds.incrementAndGet();
                        assertEquals("wind",data.getString("type"));
                        level=data.getInt("level");
                        mode="manual";
                    } else if (action.equals("setPurifierMode")) {
                        sleeps.incrementAndGet();
                        assertEquals("sleep",data.getString("mode"));
                        mode="sleep";
                    } else throw new AssertionError("unsupported API action");
                    reply=new JSONObject().put("code",0).put("result",inner);
                } else throw new AssertionError("unknown path "+path);
              } catch (Throwable error) {
                reply = new JSONObject().put("code",999).put("msg","mock-error");
              }
              byte[] bytes = reply.toString().getBytes(StandardCharsets.UTF_8);
              String response = "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n"
                  + "Content-Length: " + bytes.length + "\r\nConnection: close\r\n\r\n";
              OutputStream out = socket.getOutputStream();
              out.write(response.getBytes(StandardCharsets.US_ASCII));
              out.write(bytes);
              out.flush();
            } catch (Exception ignored) {
              if (server.isClosed()) break;
            }
          }
        }, "vesync-mock");
        serverThread.setDaemon(true);
        serverThread.start();
        client = new VeSyncClient("http://127.0.0.1:"+server.getLocalPort());
    }
    @After public void stop() throws Exception { server.close(); serverThread.join(1000); }

    @Test public void loginDiscoversCore200SAndRoundTripsOffOnSpeedsSleep() throws Exception {
        client.login("person@example.com","password");
        assertEquals(1,client.devices().size());
        assertTrue(client.read().power);
        assertTrue(client.writeOnce("power",true,null));
        VeSyncClient.Status off=client.read();
        assertFalse(off.power);
        assertNull(off.fan);
        assertNull(off.mode);
        assertEquals(1,switches.get());

        assertTrue(client.writeOnce("power",false,null));
        assertTrue(client.read().power);
        assertEquals(2,switches.get());

        for(int i=1;i<=3;i++){
            assertTrue(client.writeOnce("speed",true,i));
            VeSyncClient.Status latest=client.read();
            assertEquals("manual",latest.mode);
            assertEquals(new String[]{"Low","Medium","High"}[i-1],latest.fan);
        }
        assertEquals(3,speeds.get());
        assertTrue(client.writeOnce("sleep",true,null));
        assertEquals("sleep",client.read().mode);
        assertEquals("Sleep",client.read().fan);
        assertEquals(1,sleeps.get());
        assertEquals(2,switches.get());
        assertTrue(reads.get()>8);
    }

    @Test public void stalePowerIntentNeverReversesAndSpeedNeverPowersOff() throws Exception {
        client.login("person@example.com","password");
        client.devices();
        try {
            client.writeOnce("power",false,null);
            fail("Expected stale intent rejection");
        } catch(java.io.IOException expected) {
            assertTrue(expected.getMessage().contains("Power changed"));
        }
        assertEquals(0,switches.get());
        assertTrue(client.writeOnce("speed",true,3));
        assertEquals(0,switches.get());
        assertEquals("High",client.read().fan);
        assertEquals(1,speeds.get());
    }
}
