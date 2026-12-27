import type { Metadata } from "next";
import { LegalPage } from "@/components/LegalPage";

export const metadata: Metadata = { title: "Not found · Seki" };

export default function NotFound() {
  return (
    <LegalPage title="No such page">
      <p>
        Nothing lives at this address. <a href="/">Go to the home page</a>.
      </p>
    </LegalPage>
  );
}
