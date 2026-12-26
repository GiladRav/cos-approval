// Static approval page (no secret, no storage beyond this tab's sessionStorage).
// 1. Shows the exact summary from the approval link. 2. Only after "Approve" does it sign Gilad in with WorkOS
// (authorization code + PKCE). 3. Sends code + verifier + the same summary to cos-approval, which verifies the
// sign-in and records one approval in the E4 ledger. The summary text is set with textContent, never as HTML.
(function () {
  "use strict";
  const C = window.COS_APPROVAL_CONFIG || {};
  const $ = (id) => document.getElementById(id);
  const say = (t) => { $("status").textContent = t; };
  const REF = /^[0-9a-f]{32}$/;
  // Owner summaries are printable ASCII only; anything else (bidi, zero-width, control) can never be consumed.
  const validSummary = (s) => typeof s === "string" && /^[ -~]{1,160}$/.test(s) && s.trim() === s;
  const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const random = (n) => b64url(crypto.getRandomValues(new Uint8Array(n)));
  const pageUrl = C.pageUrl;
  const KEY = "cos_approval_tx";

  // Display only. The approved text stays the exact summary below it.
  const bothRuns = (s) => /^COS pre\+post PR#/.test(s);

  function show(ref, summary) {
    if (bothRuns(summary)) $("lead").textContent = "האישור מתיר שתי הרצות בדיקה של אותה גרסה מאושרת, כפי שהיא כתובה כאן: " +
      "אחת לפני המיזוג ואחת אחריו, כל עוד האישור בתוקף. הוא לא מתיר פרסום, מיזוג או הפעלה.";
    $("ref").textContent = ref;
    $("summary").textContent = summary;
    if (summary.startsWith("HR12 ")) say("יש להשוות את סוג הפעולה והגיבוב המלא לתצוגה שאישרת במחשב. אם אין התאמה יש לבטל.");
  }
  function done(text) {
    $("actions").hidden = true;
    say(text);
    history.replaceState(null, "", pageUrl);
  }

  // Never inside a frame: an approval click must be Gilad's own, on this page.
  if (window.top !== window.self) { document.body.textContent = ""; return; }
  if (!C.pageUrl || !C.authorizeUrl || !C.clientId || !C.apiUrl) { done("הדף עדיין לא הוגדר. שום דבר לא אושר."); return; }
  if (location.origin + location.pathname !== C.pageUrl) {
    // One exact address, so the sign-in returns to the registered redirect URI.
    location.replace(C.pageUrl + location.search);
    return;
  }
  const q = new URLSearchParams(location.search);

  if (q.has("code") || q.has("error")) {
    // Return from WorkOS sign-in.
    let tx = null;
    try { tx = JSON.parse(sessionStorage.getItem(KEY) || "null"); } catch (_) { tx = null; }
    sessionStorage.removeItem(KEY);
    if (!tx || q.get("state") !== tx.state || !REF.test(tx.ref) || !validSummary(tx.summary) || Date.now() > tx.exp) {
      done("ההתחברות לא תואמת בקשת אישור פתוחה. שום דבר לא אושר. פתח שוב את קישור האישור."); return;
    }
    show(tx.ref, tx.summary);
    if (q.has("error") || !q.get("code")) { done("ההתחברות לא הושלמה. שום דבר לא אושר."); return; }
    $("actions").hidden = true;
    say("רושם את האישור…");
    fetch(C.apiUrl, {
      method: "POST", mode: "cors", credentials: "omit", redirect: "error",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: q.get("code"), code_verifier: tx.verifier, source_reference: tx.ref, summary: tx.summary }),
    }).then((r) => r.json().then((j) => ({ ok: r.ok, j }))).then(({ ok, j }) => {
      if (tx.summary.startsWith("HR12 ")) {
        done(ok && j.ok ? "הרישום התקבל. יש לבדוק את תוצאת הבקשה המקורית במחשב. אין לשגר שוב." :
          "הרישום לא אומת. יש לבדוק את הבקשה המקורית ואת יומן האישורים.");
        return;
      }
      if (ok && j.ok && j.duplicate) {
        done(j.status === "RESOLVED"
          ? "הפעולה הזו כבר אושרה ובוצעה. אין צורך באישור נוסף."
          : "הפעולה הזו כבר אושרה. אפשר לחזור לשיחה ולבקש לבצע שוב את אותה פעולה בדיוק.");
      } else if (ok && j.ok) {
        const until = new Date(j.expires_at).toLocaleTimeString("he-IL", { hour: "2-digit", minute: "2-digit" });
        done(`אושר. אפשר לחזור לשיחה ולבקש לבצע שוב את אותה פעולה בדיוק (תקף עד ${until}, ${bothRuns(tx.summary) ? "להרצה אחת לפני המיזוג ואחת אחריו" : "לשימוש אחד"}).`);
      } else if (j && j.outcome === "unknown") {
        done("לא ברור אם האישור נרשם. בקש מה-Chief of Staff לנסות שוב; אם יידרש אישור, פתח את הקישור החדש.");
      } else {
        done("האישור לא נרשם (" + String((j && j.error) || "error") + "). שום דבר לא בוצע.");
      }
    }).catch(() => done(tx.summary.startsWith("HR12 ") ?
      "לא ברור אם האישור נרשם. יש לבדוק את הבקשה המקורית ואת יומן האישורים. אין לשגר שוב." :
      "לא ברור אם האישור נרשם. בקש מה-Chief of Staff לנסות שוב."));
    return;
  }

  const ref = q.get("ref");
  const summary = q.get("summary");
  if (!REF.test(ref || "") || !validSummary(summary)) { done("קישור האישור אינו תקין. שום דבר לא אושר."); return; }
  show(ref, summary);
  $("decline").addEventListener("click", () => done("לא אושר. שום דבר לא נרשם ושום פעולה לא בוצעה."));
  $("approve").addEventListener("click", async () => {
    $("approve").disabled = true;
    const verifier = random(48);
    const challenge = b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
    const state = random(24);
    sessionStorage.setItem(KEY, JSON.stringify({ state, verifier, ref, summary, exp: Date.now() + 10 * 60000 }));
    const p = new URLSearchParams({
      response_type: "code", client_id: C.clientId, redirect_uri: pageUrl, state,
      code_challenge: challenge, code_challenge_method: "S256",
    });
    location.assign(C.authorizeUrl + "?" + p.toString());
  });
})();
