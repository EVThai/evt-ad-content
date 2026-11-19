"use client";

// dropdown ที่พิมพ์ค้นหาได้ (AD-139) — ใช้แทน <select> ทั้งเว็บ
// คลิก/โฟกัสแล้วพิมพ์เพื่อกรอง (ไม่สนตัวพิมพ์) · ลูกศรขึ้น/ลง + Enter เลือก · Esc ปิด
// ใช้แบบควบคุม (value + onChange) หรือในฟอร์มธรรมดา (name + defaultValue) · required ใช้การตรวจของ browser ได้เหมือน <select>
import { useId, useMemo, useRef, useState } from "react";

export type SearchOption = { value: string; label: string };

export function SearchSelect({
  options,
  value,
  defaultValue = "",
  onChange,
  name,
  emptyLabel,
  placeholder = "พิมพ์เพื่อค้นหา…",
  required,
  disabled,
  className = "",
  "aria-label": ariaLabel,
}: {
  options: SearchOption[];
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  /** ส่งค่าไปกับฟอร์ม (GET/POST) */
  name?: string;
  /** ตัวเลือกค่าว่าง เช่น "— เลือก —" หรือ "ทั้งหมด" · ไม่ส่ง = ไม่มีตัวเลือกค่าว่าง */
  emptyLabel?: string;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  /** คลาสของช่อง (ใช้คลาสเดิมของ <select> ได้) */
  className?: string;
  "aria-label"?: string;
}) {
  const [inner, setInner] = useState(defaultValue);
  const current = value ?? inner;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);

  const all = useMemo(() => (emptyLabel !== undefined ? [{ value: "", label: emptyLabel }, ...options] : options), [options, emptyLabel]);
  const selected = all.find((o) => o.value === current);
  const q = query.trim().toLowerCase();
  const shown = q ? all.filter((o) => o.label.toLowerCase().includes(q) || o.value.toLowerCase().includes(q)) : all;

  function pick(o: SearchOption) {
    if (value === undefined) setInner(o.value);
    onChange?.(o.value);
    setOpen(false);
    setQuery("");
    inputRef.current?.blur();
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) setOpen(true);
      setActive((i) => Math.max(0, Math.min(shown.length - 1, i + (e.key === "ArrowDown" ? 1 : -1))));
    } else if (e.key === "Enter") {
      if (open && shown[active]) {
        e.preventDefault();
        pick(shown[active]);
      }
    } else if (e.key === "Escape") {
      setOpen(false);
      setQuery("");
    }
  }

  return (
    <div className="relative">
      <input
        ref={inputRef}
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-label={ariaLabel}
        disabled={disabled}
        // ปิดอยู่ = แสดงชื่อที่เลือก · เปิด = ช่องค้นหา
        value={open ? query : (selected?.label ?? "")}
        placeholder={open ? (selected?.label ?? placeholder) : (emptyLabel ?? placeholder)}
        onFocus={() => {
          setOpen(true);
          setQuery("");
          setActive(Math.max(0, all.findIndex((o) => o.value === current)));
        }}
        onBlur={() => {
          setOpen(false);
          setQuery("");
        }}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
          if (!open) setOpen(true);
        }}
        onKeyDown={onKeyDown}
        className={`${className} pr-8`}
      />
      <span aria-hidden className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-xs text-gray-400">
        ▾
      </span>
      {/* ค่าที่ส่งไปกับฟอร์ม + ให้ browser ตรวจ required (ช่องที่มองไม่เห็นแต่โฟกัสได้) */}
      <input
        tabIndex={-1}
        aria-hidden
        name={name}
        value={current}
        required={required}
        onChange={() => undefined}
        onFocus={() => inputRef.current?.focus()}
        className="pointer-events-none absolute bottom-0 left-1/2 h-px w-px opacity-0"
      />
      {open && (
        <ul
          id={listId}
          role="listbox"
          className="absolute z-30 mt-1 max-h-64 w-full min-w-48 overflow-auto rounded-xl border border-gray-200 bg-white py-1 text-sm shadow-lg"
        >
          {shown.length === 0 ? (
            <li className="px-3 py-2 text-gray-400">ไม่พบ &quot;{query.trim()}&quot;</li>
          ) : (
            shown.map((o, i) => (
              <li
                key={o.value}
                role="option"
                aria-selected={o.value === current}
                // mousedown ก่อน blur ของช่อง — ไม่งั้นรายการปิดก่อนคลิกถึง
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(o);
                }}
                onMouseEnter={() => setActive(i)}
                className={`cursor-pointer px-3 py-1.5 ${i === active ? "bg-green-50 text-brand" : ""} ${o.value === current ? "font-medium" : ""} ${o.value === "" ? "text-gray-500" : ""}`}
              >
                {o.label}
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
