import emailjs from "@emailjs/browser";

const SERVICE_ID  = "service_ttil3u7";
const TEMPLATE_ID = "template_h1hltac";
const PUBLIC_KEY  = "kmvfhXd2PTFTswGXj";

// LocalStorage key — tracks which agreements already had a reminder sent
const SENT_KEY = "dms-reminder-sent";

function getSentLog() {
  try { return JSON.parse(localStorage.getItem(SENT_KEY) || "{}"); }
  catch { return {}; }
}

function markSent(docId, monthKey) {
  const log = getSentLog();
  log[docId] = monthKey;
  localStorage.setItem(SENT_KEY, JSON.stringify(log));
}

function alreadySent(docId, monthKey) {
  const log = getSentLog();
  return log[docId] === monthKey;
}

function formatDate(dateStr) {
  if (!dateStr) return "—";
  return new Date(dateStr).toLocaleDateString("en-IN", {
    day: "2-digit", month: "long", year: "numeric"
  });
}

export async function checkAgreementExpiry(docs) {
  try {
    emailjs.init(PUBLIC_KEY);

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const in14Days = new Date(today);
    in14Days.setDate(today.getDate() + 14);

    const agreements = docs.filter(
      d => d.categoryId === "agreement" && d.applicationEndDate
    );

    console.log(`[DMS Reminder] Checking ${agreements.length} agreement(s)...`);
    console.log(`[DMS Reminder] Today: ${today.toDateString()}, Window end: ${in14Days.toDateString()}`);

    for (const doc of agreements) {
      const endDate = new Date(doc.applicationEndDate);
      endDate.setHours(0, 0, 0, 0);

      const daysLeft = Math.ceil((endDate - today) / (1000 * 60 * 60 * 24));

      console.log(`[DMS Reminder] "${doc.documentName}" ends ${endDate.toDateString()} — ${daysLeft} days left`);

      // Skip if already expired
      if (daysLeft < 0) {
        console.log(`[DMS Reminder] Skipping — already expired`);
        continue;
      }

      // Skip if more than 14 days away
      if (daysLeft > 14) {
        console.log(`[DMS Reminder] Skipping — more than 14 days away`);
        continue;
      }

      // Use year+month as key so reminder re-fires next month if not acted on
      const monthKey = `${endDate.getFullYear()}-${endDate.getMonth()}`;

      if (alreadySent(doc.id, monthKey)) {
        console.log(`[DMS Reminder] Skipping — reminder already sent this month`);
        continue;
      }

      console.log(`[DMS Reminder] Sending email for "${doc.documentName}"...`);

      await emailjs.send(SERVICE_ID, TEMPLATE_ID, {
        agreement_name: doc.documentName || doc.originalFilename || "Unnamed Agreement",
        agreement_type: doc.agreementType  || "—",
        party_name:     doc.partyToAgreement || "—",
        end_date:       formatDate(doc.applicationEndDate),
        days_remaining: daysLeft,
      });

      markSent(doc.id, monthKey);
      console.log(`[DMS Reminder] ✅ Email sent for "${doc.documentName}"`);
    }
  } catch (err) {
    console.error("[DMS Reminder] Error:", err);
  }
}

// Call this from browser console to reset the sent log if needed:
// localStorage.removeItem("dms-reminder-sent")
