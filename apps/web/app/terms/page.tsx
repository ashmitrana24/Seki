import type { Metadata } from "next";
import { ContactLink, LegalPage } from "@/components/LegalPage";

export const metadata: Metadata = {
  title: "Terms · Seki",
  description: "The terms for using the Seki website and its early access list.",
};

export default function Terms() {
  return (
    <LegalPage title="Terms" updated="23 December 2026">
      <p>
        These terms cover the Seki website and its early access list. Seki is built by one person, Ashmit. By using the
        site, you agree to them.
      </p>

      <h2>The early access list</h2>
      <p>
        Joining is free and commits you to nothing. It does not guarantee access, a date or a price. Please sign up
        only with an email address that is yours. What happens to it is on the <a href="/privacy">privacy page</a>.
      </p>

      <h2>What the site shows</h2>
      <p>
        The console and the sample calls on the home page are demonstrations with made-up data. Plans, prices and
        features can change before launch, and nothing on the site is an offer to sell.
      </p>

      <h2>The Seki software</h2>
      <p>
        The software is open source under the Apache License 2.0. That license, not this page, sets the terms for using,
        changing and sharing it.
      </p>

      <h2>Fair use</h2>
      <p>
        Do not try to break the site, overload it, or sign up other people without their permission. To report a
        security problem, write to <ContactLink /> before telling anyone else.
      </p>

      <h2>No warranty</h2>
      <p>
        The site is provided as it is, without any warranty. As far as the law allows, Ashmit is not liable for losses
        that come from using it. Nothing here limits rights that the law does not allow to be limited.
      </p>

      <h2>Changes and contact</h2>
      <p>
        If these terms change, the date at the top changes with them. Questions go to <ContactLink />.
      </p>
    </LegalPage>
  );
}
