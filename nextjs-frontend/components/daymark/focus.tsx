"use client";

import { useEffect, useState } from "react";
import { Play, Pause, RotateCcw, Timer } from "lucide-react";
import type { Copy } from "./copy";
import type { Task } from "./types";

export function FocusTimer({ t, task, tasks, onSelect }: { t: Copy; task?: Task; tasks: Task[]; onSelect: (id: string) => void }) {
  const [duration, setDuration] = useState(25);
  const [remaining, setRemaining] = useState(25 * 60);
  const [deadline, setDeadline] = useState<number | null>(null);
  useEffect(() => {
    if (deadline === null) return;
    const tick = () => {
      const next = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setRemaining(next);
      if (next === 0) setDeadline(null);
    };
    const id = window.setInterval(tick, 250);
    return () => window.clearInterval(id);
  }, [deadline]);
  const changeDuration = (mins: number) => {
    setDuration(mins); setRemaining(mins * 60); setDeadline(null);
  };
  const toggle = () => {
    if (deadline !== null) {
      setRemaining(Math.max(0, Math.ceil((deadline - Date.now()) / 1000)));
      setDeadline(null);
    } else {
      const seconds = remaining || duration * 60;
      setRemaining(seconds);
      setDeadline(Date.now() + seconds * 1000);
    }
  };
  const progress = 360 * remaining / (duration * 60);
  const time = `${Math.floor(remaining / 60).toString().padStart(2, "0")}:${(remaining % 60).toString().padStart(2, "0")}`;
  return (
    <section className="dm-focus">
      <div className="dm-panel-heading"><span className="dm-focus-icon"><Timer size={17} /></span><h2>{t.focus}</h2></div>
      <div className="dm-focus-modes">
        {[25, 50, 5].map(mins => <button key={mins} onClick={() => changeDuration(mins)} className={duration === mins ? "is-active" : ""}>{mins} {t.minutes}</button>)}
      </div>
      <div className="dm-timer-ring" style={{ "--timer-angle": `${progress}deg` } as React.CSSProperties}>
        <div className="dm-timer-inner">
          <strong dir="ltr">{time}</strong><span>{remaining === 0 ? t.finished : t.focusHint}</span>
        </div>
      </div>
      <div className="dm-timer-controls">
        <button className="dm-timer-start" onClick={toggle}>{deadline !== null ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}{deadline !== null ? t.pause : remaining < duration * 60 && remaining > 0 ? t.resume : t.start}</button>
        <button className="dm-timer-reset" onClick={() => changeDuration(duration)} title={t.reset} aria-label={t.reset}><RotateCcw size={17} /></button>
      </div>
      <label className="dm-focus-task">
        <span><small>{t.focusFor}</small><select aria-label={t.focusFor} value={task?.id || ""} onChange={e => onSelect(e.target.value)}>
          <option value="" disabled>{t.noFocus}</option>
          {tasks.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
        </select></span>
      </label>
    </section>
  );
}
