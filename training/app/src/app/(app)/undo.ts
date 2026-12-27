// A message with a way back: at the bottom, by the thumb, and long enough to
// read and to reach. The size of its button is in training.css.
export const UNDO = { duration: 8000, position: "bottom-center" } as const;
// One message at a time about the week, and it leaves when the week is approved,
// cancelled or put back: its undo belongs to the week before that.
export const WEEK_TOAST = "week-edit";
