// Whether repeating a failed call is safe, per error code, so an agent does
// not have to guess whether a second try could double an action.
//
// "Nothing changed" is per backend request: a multi-step call (choosePath,
// typeText over several lines) may have done earlier steps before it fails.
//
//   safe         Nothing changed. The same call may work after a short wait.
//   check_first  The action may have happened, in whole or in part. Read the
//                screen before repeating it.
//   fix_first    Nothing changed, and the same call fails again until the
//                cause is fixed (the hint says how).
//   no           Don't retry: the user said no or stopped the call, or this
//                device can't do it. Ask the user or take another route.
//
// docs/api.md ("Errors and retries") lists the same table; a unit test keeps
// them in step.

export const RETRY = Object.freeze({
  // Approval and the user
  denied: ["no", "The user or the deny list refused this app. Don't retry; ask the user."],
  not_allowed: ["no", "The app is not on the allow list. Ask the user to run nostrings allow with the app's name."],
  needs_approval: ["no", "No dialog could ask the user. Ask them, then they run the command in the message."],
  stopped: ["no", "The user or a time limit stopped the call. Don't redo it unless the user asks."],
  cancelled: ["no", "The call was stopped (Escape or Stop) before it ran or sent any input. Don't redo it unless the user asks."],
  open_on_phone: ["no", "The user has this app open on the phone. Nothing changed; ask them to close it, or use {foreground: true}."],
  open_in_other_session: ["no", "Another nostrings session has this app open. Wait for it to finish."],
  unsupported: ["no", "This device can't do this. Take another route."],
  hidden_unavailable: ["no", "Hidden screens need Android 14 or later. Use {foreground: true}."],

  // Nothing happened; repeat after a wait
  not_visible: ["safe", "The app or element is not on screen (starting, closed, or scrolled away). Wait, app.activate() or scroll, then retry."],
  app_in_use: ["safe", "Another nostrings session is acting in this app; nothing was sent. Retry after the seconds in the message, or work in another app."],
  busy: ["safe", "An approval dialog is open or too many requests are queued. Retry once it clears."],
  activate_failed: ["safe", "Bringing an app forward twice does no harm. If it keeps failing, a modal dialog or another Space may be in the way."],
  background_unavailable: ["safe", "nostrings falls back to foreground input by itself."],
  background_unconfirmed: ["safe", "nostrings falls back to foreground input by itself."],

  // Nothing happened; fix the cause first
  locked: ["fix_first", "The screen is locked. Wait for the user to unlock it."],
  stale_index: ["fix_first", "Read the tree again and use the new index."],
  no_window: ["fix_first", "The window is gone or not capturable. Check app.windows() and pick another."],
  no_frame: ["fix_first", "The element is not on screen. Scroll it into view or use another element."],
  not_found: ["fix_first", "Nothing matched. Check the name (ui.apps()) or the query."],
  not_running: ["fix_first", "The app has quit. Open it again (app.activate())."],
  permission: ["fix_first", "An OS permission is missing. Run nostrings doctor and ask the user to grant it."],
  bad_key: ["fix_first", "Nothing was pressed. Fix the key name."],
  bad_request: ["fix_first", "Fix the arguments."],
  not_owned: ["fix_first", "That window belongs to another app. Use this app's window."],
  outside_app: ["fix_first", "Nothing was sent: another window covers that point. Raise this app's window or use another point."],
  other_space: ["fix_first", "The window is on another Space. app.activate() switches there."],
  label_only: ["fix_first", "Nothing was renamed. Follow the steps in the message."],
  phone_screen_only: ["fix_first", "This key acts on the phone's own screen. Use {foreground: true}."],
  not_secure_field: ["fix_first", "Nothing was typed. Click the password field (with the app in front) first."],
  no_file_panel: ["fix_first", "Nothing was typed. Open the file panel first."],
  no_devtools: ["fix_first", "No usable DevTools port. The user must start the app with --remote-debugging-port or turn on Chrome's toggle."],
  go_to_folder_missing: ["fix_first", "No path was typed. Read the tree to see what the panel shows."],
  sheet_open: ["fix_first", "Full screen did not change. Close the sheet (dialog or file panel) on the window first."],

  // The action may have happened
  not_responding: ["check_first", "The app is busy or hung. Reads are safe to repeat after a wait; an action may still land, so read before repeating it."],
  action_failed: ["check_first", "Apps sometimes report a failure for an action that worked. Read before repeating it."],
  go_to_folder_failed: ["check_first", "The panel may be in another folder now. Read the tree before trying again."],
  file_panel_open: ["check_first", "The file may already be saved or chosen, or a prompt is showing. Read the tree first."],
  moved_to_phone_screen: ["check_first", "The app moved itself to the phone's screen. Read it before acting again."],
  exact_unavailable: ["check_first", "Text with several lines may be partly inserted. Read the field, focus a text field, or use typeText()."],
  timeout: ["check_first", "The call may still have run. Check its effect before repeating it."],
  app_function_error: ["check_first", "The app reported an error; it may have done part of the work. Check before repeating."],
  failed: ["check_first", "Unknown failure; the action may have happened. Read before repeating it."],
  error: ["check_first", "Unknown failure; the action may have happened. Read before repeating it."],
});

export const RETRY_VALUES = Object.freeze(["safe", "check_first", "fix_first", "no"]);

// Sets error.retry and error.hint from error.code. Unknown codes get
// check_first: without knowing, assume the action may have happened.
export function withRetry(error) {
  if (!error || typeof error !== "object" || typeof error.code !== "string" || error.retry) return error;
  const [retry, hint] = Object.hasOwn(RETRY, error.code) ? RETRY[error.code] : RETRY.failed;
  try {
    error.retry = retry;
    error.hint = hint;
  } catch {}
  return error;
}


// One line under the error text: "[stale_index] retry: fix_first. Read the tree again ..."
export function retryLine(error) {
  withRetry(error);
  if (typeof error?.code !== "string" || !error.retry) return "";
  return `[${error.code}] retry: ${error.retry}. ${error.hint}`;
}
