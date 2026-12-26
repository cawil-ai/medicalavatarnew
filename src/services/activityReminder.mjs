export const title = 'AiVA · Cardiovascular Monitor';
export const message = 'Walking, running and other exercise can raise your heart rate. For a resting reading, wait until you are rested.';
export const cooldown = 15 * 60_000;

export function activeReading(activity) {
  return ['Walking', 'Running', 'Cycling', 'Swimming', 'Gym', 'Yoga', 'HIIT', 'Exercise'].includes(activity);
}

export function readyForReminder(last, now) {
  return !last || now - last >= cooldown || now < last;
}
