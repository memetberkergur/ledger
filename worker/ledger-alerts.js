import { DurableObject } from "cloudflare:workers";
import { nextNotification } from "./alert-schedule.js";
import { createVapidKeys, sendPush } from "./push-delivery.js";

const MINUTE = 60_000;

export function alertObject(binding, name) {
  return binding.get(binding.idFromName(name));
}

const gone = status => status === 404 || status === 410;

export class LedgerAlerts extends DurableObject {
  async vapid() {
    return this.ctx.blockConcurrencyWhile(async () => {
      const stored = await this.ctx.storage.get("vapid");
      if (stored) return stored;
      const keys = await createVapidKeys();
      await this.ctx.storage.put("vapid", keys);
      return keys;
    });
  }

  async subscribe(data) {
    const storage = this.ctx.storage;
    const current = await storage.get("reminder");
    const signature = JSON.stringify(data);
    if (current?.signature === signature) return { nextAt: current.nextAt };
    const nextAt = nextNotification(data, Date.now())?.at ?? null;
    await this.save({ ...data, signature, nextAt, attempts: 0, revision: crypto.randomUUID() });
    return { nextAt };
  }

  async save(reminder, alarmAt = reminder.nextAt) {
    const storage = this.ctx.storage;
    await storage.transaction(async tx => {
      await tx.put("reminder", reminder);
      if (alarmAt === null) await tx.deleteAlarm();
      else await tx.setAlarm(alarmAt);
    });
  }

  async disable() {
    const storage = this.ctx.storage;
    await storage.transaction(async tx => {
      await tx.delete("reminder");
      await tx.deleteAlarm();
    });
    return {};
  }

  async deliver(reminder, kind, body) {
    const keys = await alertObject(this.env.ALERTS, "vapid-v1").vapid();
    const latest = await this.ctx.storage.get("reminder");
    if (latest?.revision !== reminder.revision) return 204;
    return sendPush(reminder.subscription, keys, kind, body);
  }

  async test() {
    const storage = this.ctx.storage;
    const entry = await storage.transaction(async tx => {
      const reminder = await tx.get("reminder");
      if (!reminder) return { status: 404, error: "Bildirimleri önce etkinleştirin." };
      const last = await tx.get("lastTest") || 0;
      if (Date.now() - last < MINUTE) return { status: 429, error: "Yeni bir test için bir dakika bekleyin." };
      await tx.put("lastTest", Date.now());
      return { reminder };
    });
    if (!entry.reminder) return entry;
    const status = await this.deliver(entry.reminder, "test");
    if (gone(status)) {
      const current = await storage.get("reminder");
      if (current?.revision === entry.reminder.revision) await this.disable();
      return { status: 410, error: "Bildirim aboneliğinin süresi doldu. Bildirimleri yeniden etkinleştirin." };
    }
    return status >= 200 && status < 300 ? { sent: true } :
      { status: 502, error: "Bildirim sağlayıcısı test bildirimini kabul etmedi." };
  }

  async alarm() {
    const current = await this.ctx.storage.get("reminder");
    if (!current?.nextAt) return;
    if (current.nextAt > Date.now()) {
      await this.ctx.storage.setAlarm(current.nextAt);
      return;
    }
    const event = nextNotification(current, current.nextAt - 1);
    let status;
    try {
      status = await this.deliver(current, "closing", event?.body);
    } catch {
      status = 503;
    }
    const latest = await this.ctx.storage.get("reminder");
    if (latest?.revision !== current.revision) return;
    if (gone(status)) {
      await this.disable();
      return;
    }
    if ((status === 429 || status >= 500) && current.attempts < 3) {
      await this.save({ ...current, attempts: current.attempts + 1 }, Date.now() + 15 * MINUTE);
      return;
    }
    const nextAt = nextNotification(current, Math.max(Date.now(), current.nextAt))?.at ?? null;
    await this.save({ ...current, nextAt, attempts: 0 });
  }
}
