import { Check } from "lucide-react";

const steps = ["Site details", "Payment", "Account setup", "Confirm email"] as const;

export function RegistrationProgress({ current }: { current: 0 | 1 | 2 | 3 }) {
  return (
    <ol className="registration-progress" aria-label="Registration progress">
      {steps.map((step, index) => (
        <li key={step} className={index < current ? "is-complete" : index === current ? "is-current" : ""} aria-current={index === current ? "step" : undefined} aria-label={`${step}${index < current ? ", complete" : index === current ? ", current step" : ""}`}>
          <span className="registration-progress-number" aria-hidden="true">{index < current ? <Check size={13} /> : index + 1}</span>
          <span>{step}</span>
        </li>
      ))}
    </ol>
  );
}
