import { Catches } from "@/components/Catches";
import { Console } from "@/components/Console";
import { Cost } from "@/components/Cost";
import { Faq } from "@/components/Faq";
import { Features } from "@/components/Features";
import { Footer } from "@/components/Footer";
import { Header } from "@/components/Header";
import { Hero } from "@/components/Hero";
import { LogoSprite } from "@/components/Logo";
import { Overlays } from "@/components/Overlays";
import { Pricing } from "@/components/Pricing";
import { SiteEngine } from "@/components/SiteEngine";

export default function Page() {
  return (
    <>
      <LogoSprite />
      <Header />
      <canvas id="map" aria-hidden="true" />
      <div id="cur" aria-hidden="true">
        HOLD
      </div>
      <main>
        <Hero />
        <Cost />
        <Features />
        <Console />
        <Catches />
        <Pricing />
        <Faq />
      </main>
      <Footer />
      <Overlays />
      <SiteEngine />
    </>
  );
}
