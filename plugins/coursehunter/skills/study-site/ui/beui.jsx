// Adapted from https://beui.dev/r/task-check and https://beui.dev/r/expanding-arrow-button.
// Controlled checkboxes, local CSS and hash links. See app/THIRD_PARTY.txt.
import { motion, useReducedMotion } from 'motion/react';
import { useId, useState } from 'react';

const EASE_OUT = [0.16, 1, 0.3, 1];
const SPRING_PRESS = { type: 'spring', stiffness: 500, damping: 30, mass: 0.6 };
const SPRING_LAYOUT = { type: 'spring', stiffness: 360, damping: 32, mass: 0.6 };
const INSTANT = { duration: 0 };

export function TaskCheck({ checked, onCheckedChange, children, ...props }) {
  const reduce = useReducedMotion();
  const [ripples, setRipples] = useState(0);
  return (
    <motion.label className="task-check" initial="rest" animate="rest" whileTap={reduce ? undefined : 'press'}>
      <input type="checkbox" checked={checked} {...props} onChange={event => {
        if (event.target.checked) setRipples(count => count + 1);
        onCheckedChange(event.target.checked);
      }} />
      <motion.span className="check-box" aria-hidden="true"
        variants={{ rest: { scale: 1 }, press: { scale: 0.9 } }} transition={SPRING_PRESS}>
        {ripples > 0 && !reduce && <motion.span key={ripples} className="ripple"
          initial={{ scale: 1, opacity: 0.5 }} animate={{ scale: 2, opacity: 0 }}
          transition={{ duration: 0.45, ease: EASE_OUT }} />}
        <motion.span className="check-fill" initial={false}
          animate={{ opacity: checked ? 1 : 0, scale: checked || reduce ? 1 : 0 }}
          transition={reduce ? INSTANT : checked
            ? { scale: { type: 'spring', stiffness: 520, damping: 14, mass: 0.6 }, opacity: { duration: 0.08 } }
            : { duration: 0.14, ease: EASE_OUT, delay: 0.08 }} />
        <motion.svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={3}
          strokeLinecap="round" strokeLinejoin="round" initial={false}
          animate={{ scale: reduce || checked ? 1 : 0.4 }}
          transition={reduce ? INSTANT : { type: 'spring', stiffness: 600, damping: 13, mass: 0.5, delay: 0.06 }}>
          <motion.path d="M6 12.5l4 4L18 8" initial={false}
            animate={{ pathLength: checked ? 1 : 0, opacity: checked ? 1 : 0 }}
            transition={reduce ? INSTANT : { duration: checked ? 0.22 : 0.12, ease: EASE_OUT, delay: 0.06 }} />
        </motion.svg>
      </motion.span>
      {children && <span>{children}</span>}
    </motion.label>
  );
}

function DottedChevron() {
  return <svg viewBox="0 0 20 28" width="12" height="16" fill="currentColor">
    <circle cx="4" cy="4" r="2"/><circle cx="10" cy="9" r="2"/><circle cx="16" cy="14" r="2"/>
    <circle cx="10" cy="19" r="2"/><circle cx="4" cy="24" r="2"/>
  </svg>;
}

export function ExpandingArrowButton({ href, children }) {
  const reduce = useReducedMotion();
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const active = !reduce && (hovered || focused);
  return (
    <motion.a className="arrow-btn" href={href} onHoverStart={() => setHovered(true)}
      onHoverEnd={() => setHovered(false)} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
      whileTap={reduce ? undefined : { scale: 0.97 }} transition={SPRING_PRESS}>
      <motion.span className="arrow-track" aria-hidden="true" initial={false}
        animate={{ width: active ? 'calc(100% - 10px)' : '32px' }} transition={reduce ? INSTANT : SPRING_LAYOUT}>
        <motion.span animate={{ opacity: active ? 0 : 1 }} transition={{ duration: 0.1, ease: EASE_OUT }}>
          <DottedChevron />
        </motion.span>
        <span>{[1, 0.78, 0.54, 0.32, 0.16].map((opacity, index) => (
          <motion.span key={opacity} initial={false} animate={{ opacity: active ? opacity : 0, x: active ? 0 : -6 }}
            transition={{ duration: 0.18, delay: active ? 0.04 + index * 0.025 : 0, ease: EASE_OUT }}>
            <DottedChevron />
          </motion.span>
        ))}</span>
      </motion.span>
      <motion.span animate={{ opacity: active ? 0 : 1, x: active ? 6 : 0 }}
        transition={{ duration: 0.12, ease: EASE_OUT }}>{children}</motion.span>
    </motion.a>
  );
}

// Underline variant adapted from https://beui.dev/r/tabs.
export function Tabs({ panels, initial }) {
  const [current, setCurrent] = useState(initial);
  const id = useId();
  const reduce = useReducedMotion();
  function move(event) {
    const tabs = Array.from(event.currentTarget.querySelectorAll('[role="tab"]'));
    const at = tabs.indexOf(event.target);
    const next = { ArrowRight: (at + 1) % tabs.length, ArrowLeft: (at + tabs.length - 1) % tabs.length,
      Home: 0, End: tabs.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    tabs[next].focus();
    tabs[next].click();
  }
  return <>
    <div className="lesson-tabs" role="tablist" aria-label="Assignment" onKeyDown={move}>
      {panels.map(({ key, label }) =>
        <button type="button" role="tab" key={key} id={id + key} aria-selected={current === key}
          aria-controls={id} tabIndex={current === key ? 0 : -1} onClick={() => setCurrent(key)}>
          {label}
          {current === key && <motion.span layoutId={id} transition={reduce ? INSTANT : SPRING_LAYOUT}/>}
        </button>)}
    </div>
    <div className="lesson-panel" id={id} role="tabpanel" tabIndex={0} aria-labelledby={id + current}>
      {panels.find(panel => panel.key === current).content}
    </div>
  </>;
}
