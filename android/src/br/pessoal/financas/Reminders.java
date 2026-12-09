package br.pessoal.financas;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.text.ParseException;
import java.text.SimpleDateFormat;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

/** Agenda os avisos que as telas calculam e mostra cada um na hora marcada. */
public class Reminders extends BroadcastReceiver {
    private static final String CHANNEL = "faturas";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent.hasExtra("title")) {
            show(context, intent.getStringExtra("title"), intent.getStringExtra("text"), intent.getDataString());
        } else {
            replace(context, prefs(context).getString("list", "[]"));
        }
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences("reminders", Context.MODE_PRIVATE);
    }

    private static PendingIntent alarm(Context context, String id, String title, String text) {
        // O endereço único faz cada aviso ter o seu próprio alarme.
        Intent intent = new Intent(context, Reminders.class).setData(Uri.parse("aviso:" + Uri.encode(id)));
        if (title != null) intent.putExtra("title", title).putExtra("text", text);
        return PendingIntent.getBroadcast(context, 0, intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static void schedule(Context context, long when, PendingIntent pending) {
        AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, when, pending);
    }

    static synchronized void replace(Context context, String json) {
        try {
            JSONArray list = new JSONArray(json);
            Set<String> ids = new HashSet<String>();
            for (int i = 0; i < list.length(); i++) {
                JSONObject item = list.getJSONObject(i);
                String id = item.getString("id");
                ids.add(id);
                long when = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm", Locale.US).parse(item.getString("at")).getTime();
                // Um horário que já passou fica como está: o alarme pode estar só atrasado.
                if (when > System.currentTimeMillis()) {
                    schedule(context, when, alarm(context, id, item.getString("title"), item.getString("text")));
                }
            }
            // Cancela o que saiu da lista, como uma fatura que foi paga.
            JSONArray old = new JSONArray(prefs(context).getString("list", "[]"));
            AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
            for (int i = 0; i < old.length(); i++) {
                String id = old.getJSONObject(i).getString("id");
                if (!ids.contains(id)) alarms.cancel(alarm(context, id, null, null));
            }
            prefs(context).edit().putString("list", json).apply();
        } catch (JSONException e) {
            throw new IllegalArgumentException(e);
        } catch (ParseException e) {
            throw new IllegalArgumentException(e);
        }
    }

    static void test(Context context) {
        schedule(context, System.currentTimeMillis() + 60000,
                alarm(context, "teste", "Aviso de teste", "Os avisos estão funcionando."));
    }

    private static void show(Context context, String title, String text, String id) {
        NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        Intent open = new Intent(context, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        Notification.Builder builder = new Notification.Builder(context)
                .setSmallIcon(context.getResources().getIdentifier("notify", "drawable", context.getPackageName()))
                .setContentTitle(title)
                .setContentText(text)
                .setAutoCancel(true)
                .setContentIntent(PendingIntent.getActivity(context, 0, open, PendingIntent.FLAG_IMMUTABLE));
        try {
            // Canais de notificação são do Android 8; o SDK usado aqui é o 6, por isso a reflexão.
            Class<?> type = Class.forName("android.app.NotificationChannel");
            Object channel = type.getConstructor(String.class, CharSequence.class, int.class)
                    .newInstance(CHANNEL, "Faturas e contas", 3);
            NotificationManager.class.getMethod("createNotificationChannel", type).invoke(manager, channel);
            Notification.Builder.class.getMethod("setChannelId", String.class).invoke(builder, CHANNEL);
        } catch (ReflectiveOperationException e) {
            throw new IllegalStateException(e);
        }
        manager.notify(id, 0, builder.build());
    }
}
