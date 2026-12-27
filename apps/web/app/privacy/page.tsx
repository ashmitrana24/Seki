import type { Metadata } from "next";
import { ContactLink, LegalPage } from "@/components/LegalPage";

export const metadata: Metadata = {
  title: "Privacy · Seki",
  description: "What this website stores about you, why, and how to have it deleted.",
};

// Every statement here describes code in this app. Change them together:
// app/api/waitlist/route.ts, migrations/ and the session storage in lib/engine/scroll.ts.
export default function Privacy() {
  return (
    <LegalPage title="Privacy" updated="27 December 2026">
      <p>
        This page covers the Seki website. Seki is built by one person, Ashmit, who is responsible for the data
        described here. The short version: if you sign up, the site stores your email address and when you gave it.
        Nothing else.
      </p>

      <h2>What is stored</h2>
      <p>
        If you submit one of the email forms, the site stores your email address and the time you signed up. If you
        never submit a form, it stores nothing about you in its database.
      </p>

      <h2>What it is used for</h2>
      <p>
        To email you when early access opens, or when Seki ships something you can use. Your address is not sold, and
        not shared for anyone else&apos;s marketing.
      </p>

      <h2>Your IP address</h2>
      <p>
        When you submit a form, the server counts signups per IP address for about an hour, to stop abuse. The count is
        held in memory and never saved to the database. Vercel, which hosts the site, also counts requests per IP
        address for the same reason, and may keep its own access logs, which can include IP addresses.
      </p>

      <h2>Cookies and tracking</h2>
      <p>
        The site sets no cookies and uses no analytics or advertising trackers. If you close the email popup, your
        browser remembers that until you close the tab, so it does not open again. That note never leaves your browser.
      </p>
      <p>The console on the home page is a demo that runs in your browser. What you type there is not sent anywhere.</p>

      <h2>How long it is kept</h2>
      <p>
        Until you ask for it to be deleted, or until the list is no longer needed. The site runs on Vercel, and
        the list is stored in a database at Neon. Both process the data so that the site can run, and may do so outside
        your country.
      </p>

      <h2>Your choices</h2>
      <p>
        Write to <ContactLink /> to see what is stored about you, correct it, or have it deleted. Please write from the
        address you signed up with, so the request can be matched to it.
      </p>

      <h2>The Seki software</h2>
      <p>
        If you run Seki yourself, it runs on your own systems with your own database. This page does not cover that
        data, and the software does not send it to this website.
      </p>

      <h2>Changes</h2>
      <p>If this page changes, the date at the top changes with it.</p>
    </LegalPage>
  );
}
