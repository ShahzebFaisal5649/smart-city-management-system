// Behaviour shared by the landing pages: reveal, sticky 3D story steps.
import { reveal } from "./kit.js";

export function landing({ onStep } = {}) {
  reveal(document);
  const steps = [...document.querySelectorAll(".step")];
  if (!steps.length) return;
  const io = new IntersectionObserver(
    (entries) =>
      entries.forEach((e) => {
        if (!e.isIntersecting) return;
        steps.forEach((s) => s.classList.toggle("on", s === e.target));
        onStep?.(steps.indexOf(e.target));
      }),
    { rootMargin: "-45% 0px -45% 0px" }
  );
  steps.forEach((s) => io.observe(s));
  steps[0].classList.add("on");
}
