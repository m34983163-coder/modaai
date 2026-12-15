/**
 * Support card: who made the app and how to reach him.
 * Shown under the invitation hint on the login screen and at the bottom of the
 * sidebar (which is the mobile drawer), so it is one tap away on a phone.
 */

const OWNER = 'Mohamed Yasser';
const DISPLAY_NUMBER = '01122207606';
const TEL = '+201122207606';
const WHATSAPP = `https://wa.me/201122207606?text=${encodeURIComponent('أهلاً، معايا سؤال عن RekoAi')}`;

function PhoneIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M4.8 3h3.1l1.9 4.7-2.4 1.5a12.4 12.4 0 0 0 6.4 6.4l1.5-2.4L20 15.1v3.1a2 2 0 0 1-2.2 2A17.2 17.2 0 0 1 2.8 5.2 2 2 0 0 1 4.8 3z" />
    </svg>
  );
}

function WhatsAppIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2 22l5.25-1.38c1.45.79 3.08 1.21 4.79 1.21 5.46 0 9.91-4.45 9.91-9.91S17.5 2 12.04 2zm0 18.15c-1.53 0-3.03-.41-4.34-1.19l-.31-.18-3.12.82.83-3.04-.2-.32a8.2 8.2 0 0 1-1.26-4.33c0-4.54 3.7-8.24 8.24-8.24s8.24 3.7 8.24 8.24-3.7 8.24-8.24 8.24zm4.52-6.16c-.25-.12-1.47-.72-1.69-.81-.23-.08-.39-.12-.56.12-.16.25-.64.81-.79.97-.14.16-.29.18-.54.06-.25-.12-1.05-.39-2-1.23-.74-.66-1.24-1.47-1.38-1.72-.14-.25-.02-.38.11-.51.11-.11.25-.29.37-.43.12-.14.16-.25.25-.41.08-.16.04-.31-.02-.43-.06-.12-.56-1.35-.77-1.85-.2-.48-.41-.42-.56-.43h-.48c-.16 0-.43.06-.65.31-.23.25-.87.85-.87 2.07s.89 2.4 1.02 2.56c.12.16 1.75 2.67 4.24 3.74.59.26 1.05.41 1.41.52.59.19 1.13.16 1.56.1.47-.07 1.47-.6 1.68-1.18.21-.58.21-1.08.14-1.18-.06-.11-.22-.17-.47-.29z" />
    </svg>
  );
}

export default function SupportCard({ compact = false }: { compact?: boolean }) {
  return (
    <div className={`support ${compact ? 'compact' : ''}`}>
      <div className="support-head">
        <span className="support-dot" aria-hidden="true" />
        <span className="support-title">الدعم والتواصل</span>
      </div>
      <p className="support-credit" dir="ltr">
        Created by: {OWNER}
      </p>
      <div className="support-rows">
        <a className="support-phone" href={`tel:${TEL}`} dir="ltr" aria-label={`اتصل على ${DISPLAY_NUMBER}`}>
          <PhoneIcon />
          <span>{DISPLAY_NUMBER}</span>
        </a>
        <a
          className="support-wa"
          href={WHATSAPP}
          target="_blank"
          rel="noreferrer noopener"
          aria-label="كلمني على واتساب"
        >
          <WhatsAppIcon />
          <span>واتساب</span>
        </a>
      </div>
    </div>
  );
}
