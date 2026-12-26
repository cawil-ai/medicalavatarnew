import { useState } from 'react';
import { toast } from 'sonner';
import { account } from '../../lib/appwrite';
import { useUserProfile } from '../../context/UserProfileContext';
import { message, title, readyForReminder } from '../../services/activityReminder.mjs';

const preference = 'aiva.activityPush';
const lastAlert = 'aiva.activityReminderAt';
const route = '/api/activity-push';
const enabled = () => 'Notification' in window && Notification.permission === 'granted'
  && localStorage.getItem(preference) === 'on';

async function subscribe(reg: ServiceWorkerRegistration) {
  const existing = await reg.pushManager.getSubscription();
  if (existing) return existing;
  const response = await fetch(route);
  if (!response.ok) throw new Error('Push unavailable');
  const { publicKey } = await response.json();
  return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey });
}

async function notifyDevice() {
  if (!enabled()) return;
  const reg = await navigator.serviceWorker.getRegistration('/');
  if (!reg) return;
  try {
    const subscription = await subscribe(reg);
    const { jwt } = await account.createJWT();
    if (!enabled()) return;
    const response = await fetch(route, {
      method: 'POST', headers: { Authorization: 'Bearer ' + jwt, 'Content-Type': 'application/json' },
      body: JSON.stringify(subscription),
    });
    if (response.ok || response.status === 429) return;
    if (response.status === 410) await subscription.unsubscribe();
  } catch { /* Local notifications also work without the push service. */ }
  if (enabled()) await reg.showNotification(title, { body: message, tag: 'aiva-activity', icon: '/assets/AIVA.png' });
}

let last = 0;
export function useActivityReminder() {
  const { addNotification } = useUserProfile();
  return () => {
    const now = Date.now();
    try { last = Number(localStorage.getItem(lastAlert)) || last; } catch { /* memory only */ }
    if (!readyForReminder(last, now)) return;
    last = now;
    try { localStorage.setItem(lastAlert, String(now)); } catch { /* memory only */ }
    addNotification(title + ' — ' + message);
    toast.info(title, { description: message, duration: 8000 });
    void notifyDevice().catch(() => { /* the in-app reminder is already visible */ });
  };
}

export function ActivityReminderSwitch() {
  const [on, setOn] = useState(enabled);
  const [busy, setBusy] = useState(false);
  const toggle = async () => {
    if (on) {
      localStorage.removeItem(preference);
      setOn(false);
      void navigator.serviceWorker.getRegistration('/').then(async reg =>
        (await reg?.pushManager?.getSubscription())?.unsubscribe()).catch(() => {});
      return;
    }
    if (!('Notification' in window) || !('serviceWorker' in navigator)) {
      toast.info('Activity reminders are available in AiVA. On iPhone, add AiVA to your Home Screen and open it there to enable notifications.');
      return;
    }
    setBusy(true);
    try {
      if (await Notification.requestPermission() !== 'granted') {
        toast.info('Reminders will stay in AiVA. Allow notifications in your device settings to receive them outside the app.');
        return;
      }
      await navigator.serviceWorker.register('/activity-worker.js');
      const reg = await navigator.serviceWorker.ready;
      const pushed = await subscribe(reg).then(() => true).catch(() => false);
      localStorage.setItem(preference, 'on');
      setOn(true);
      toast.success(pushed ? 'Activity notifications enabled' : 'Local reminders enabled while AiVA is open');
    } catch {
      toast.info('Device notifications unavailable. Reminders will still appear in AiVA.');
    } finally {
      setBusy(false);
    }
  };
  return <button type="button" aria-pressed={on} disabled={busy} onClick={toggle}
    style={{ padding: '9px 14px', borderRadius: 12, border: '1px solid #456487', color: on ? '#72e4bb' : '#c6dffa', background: '#10203c', fontWeight: 600, cursor: 'pointer' }}>
    {busy ? 'Setting up…' : on ? 'Activity notifications on' : 'Enable activity notifications'}
  </button>;
}
