import { FAQ } from "@/content/site";
import { FaqItem } from "./FaqItem";
import { GetAccessButton } from "./buttons";
import { Rise, Seam, Walls } from "./ui";

export function Faq() {
  return (
    <section id="faq" className="darkb">
      <Walls />
      <Seam from="#f1eee7" to="#191919" />
      <div className="l">
        <Rise>Before you let agents loose</Rise>
        <GetAccessButton />
      </div>
      <div id="ql">
        {FAQ.map((item, i) => (
          <FaqItem key={item.q} number={i + 1} question={item.q} answer={item.a} link={item.link} startOpen={i === 0} />
        ))}
      </div>
    </section>
  );
}
