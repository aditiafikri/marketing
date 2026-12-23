import React, { memo, useMemo, useState } from 'react';
import { Bus, CircleDot } from 'lucide-react';

const SeatBox = memo(function SeatBox({ number, filled, catalogMode }) {
  return (
    <div
      className={`flex ${catalogMode ? 'h-8 w-8' : 'h-9 w-9'} flex-col items-center justify-center rounded-lg border text-[10px] font-bold select-none pointer-events-none ${
        catalogMode
          ? 'border-blue-300 bg-blue-50/90 text-blue-800'
          : filled
          ? 'border-blue-600 bg-blue-600 text-white'
          : 'border-slate-200 bg-white text-slate-400'
      }`}
    >
      <span
        className={`mb-0.5 h-0.5 w-4 rounded-full ${
          catalogMode ? 'bg-blue-400' : filled ? 'bg-sky-200' : 'bg-slate-200'
        }`}
      />
      <span className="leading-none tabular-nums">{String(number).padStart(2, '0')}</span>
    </div>
  );
});

function BusSeatMap({
  unitName = 'Armada PO TAM',
  seatCapacity = 48,
  hasToilet = false,
  occupiedCount = 0,
  units = [],
  mode = 'manifest',
}) {
  const isCatalog = mode === 'catalog';
  const [activeUnitIdx, setActiveUnitIdx] = useState(0);

  const unitList = units.length > 0 ? units : [{ unit_name: unitName, seat_capacity: seatCapacity }];
  const currentUnit = unitList[activeUnitIdx] || unitList[0];
  const capacity = Math.max(12, Number(currentUnit.seat_capacity || seatCapacity || 48));

  const occupiedOnThisUnit = useMemo(() => {
    let remaining = Number(occupiedCount || 0);
    for (let i = 0; i < activeUnitIdx; i++) {
      remaining = Math.max(0, remaining - Number(unitList[i].seat_capacity || capacity));
    }
    return Math.min(capacity, Math.max(0, remaining));
  }, [occupiedCount, activeUnitIdx, unitList, capacity]);

  const layout = useMemo(() => {
    const rows = [];
    let backRowSeats = 0;
    let bodySeats = capacity;

    if (!hasToilet && capacity >= 31) {
      const rem = (capacity - 5) % 4;
      if (rem === 0 || rem === 2) {
        backRowSeats = 5;
        bodySeats = capacity - 5;
      }
    }

    let seatNum = 1;
    const totalFullRows = Math.ceil(bodySeats / 4);

    for (let r = 0; r < totalFullRows; r++) {
      const isToiletRow = hasToilet && r >= totalFullRows - 2;
      if (isToiletRow) {
        const right1 = seatNum <= bodySeats ? seatNum++ : null;
        const right2 = seatNum <= bodySeats ? seatNum++ : null;
        rows.push({
          type: r === totalFullRows - 2 ? 'toilet-top' : 'toilet-bottom',
          left: [],
          right: [right1, right2].filter(Boolean),
        });
      } else {
        const l1 = seatNum <= bodySeats ? seatNum++ : null;
        const l2 = seatNum <= bodySeats ? seatNum++ : null;
        const r1 = seatNum <= bodySeats ? seatNum++ : null;
        const r2 = seatNum <= bodySeats ? seatNum++ : null;
        rows.push({
          type: 'normal',
          left: [l1, l2].filter(Boolean),
          right: [r1, r2].filter(Boolean),
        });
      }
    }

    const backSeats = [];
    while (seatNum <= capacity) {
      backSeats.push(seatNum++);
    }
    if (backRowSeats > 0 && backSeats.length === 0) {
      for (let i = 0; i < backRowSeats; i++) backSeats.push(bodySeats + i + 1);
    }

    return { rows, backSeats };
  }, [capacity, hasToilet]);

  return (
    <div className="flex h-full flex-col rounded-2xl border border-slate-200 bg-white overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
        <div className="flex items-center gap-2">
          <Bus className="h-4 w-4 text-blue-600" />
          <span className="text-xs font-extrabold text-slate-900">
            {isCatalog ? 'Konfigurasi Seat Katalog' : 'Denah Kursi Armada'}
          </span>
        </div>
        <span className="text-[10px] font-semibold text-slate-400">{capacity} Seat</span>
      </div>

      {/* Multi-Bus Switcher if > 1 unit */}
      {unitList.length > 1 && (
        <div className="flex flex-wrap gap-1.5 border-b border-slate-100 bg-slate-50 px-3 py-2">
          {unitList.map((u, idx) => (
            <button
              key={u.id || idx}
              type="button"
              onClick={() => setActiveUnitIdx(idx)}
              className={`rounded-lg px-2.5 py-1 text-[10px] font-bold ${
                activeUnitIdx === idx
                  ? 'bg-blue-700 text-white'
                  : 'border border-slate-200 bg-white text-slate-600'
              }`}
            >
              Bus {idx + 1}: {u.unit_name}
            </button>
          ))}
        </div>
      )}

      {/* Deck Badge + Toilet Indicator */}
      <div className="flex items-center justify-center gap-2 pt-3 pb-2">
        <span className="rounded-lg bg-slate-900 px-3 py-1 text-[10px] font-extrabold tracking-wider text-white uppercase">
          DECK 1
        </span>
        <span
          className={`rounded-lg px-2.5 py-1 text-[10px] font-bold ${
            hasToilet
              ? 'bg-sky-100 text-sky-800 border border-sky-200'
              : 'bg-slate-100 text-slate-600'
          }`}
        >
          {hasToilet ? 'Dengan Toilet' : 'Non Toilet'}
        </span>
      </div>

      {/* Static Lightweight Bus Cabin */}
      <div className={`flex-1 overflow-y-auto ${isCatalog ? 'px-3 pb-3' : 'px-4 pb-4'}`}>
        <div className="mx-auto w-full max-w-[244px] rounded-2xl border border-slate-200 bg-slate-50 p-3">
          {/* Front Cabin */}
          <div className="mb-2.5 flex items-center justify-between border-b border-dashed border-slate-200 pb-2">
            <span className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[9px] font-bold text-slate-500">
              PINTU
            </span>
            <span className="inline-flex items-center gap-1 rounded-md bg-slate-900 px-2 py-0.5 text-[9px] font-bold text-sky-300">
              <CircleDot className="h-3 w-3" />
              SUPIR
            </span>
          </div>

          {/* Seat Rows */}
          <div className="space-y-1.5">
            {layout.rows.map((row, idx) => (
              <div key={idx} className="flex items-center justify-between gap-2">
                {row.type === 'toilet-top' ? (
                  <div className="flex h-9 w-[78px] items-center justify-center gap-1 rounded-lg border border-dashed border-sky-400 bg-sky-50 text-[9px] font-extrabold text-sky-800">
                    <span>🚻</span>
                    <span>TOILET</span>
                  </div>
                ) : row.type === 'toilet-bottom' ? (
                  <div className="flex h-9 w-[78px] items-center justify-center rounded-lg border border-slate-200 bg-slate-100 text-[8px] font-bold text-slate-400">
                    PINTU TENGAH
                  </div>
                ) : (
                  <div className="flex gap-1.5">
                    {row.left.map((num) => (
                      <SeatBox key={num} number={num} filled={num <= occupiedOnThisUnit} catalogMode={isCatalog} />
                    ))}
                  </div>
                )}

                <div className="w-3 text-center text-[8px] text-slate-300">•</div>

                <div className="flex gap-1.5">
                  {row.right.map((num) => (
                    <SeatBox key={num} number={num} filled={num <= occupiedOnThisUnit} catalogMode={isCatalog} />
                  ))}
                </div>
              </div>
            ))}

            {layout.backSeats.length > 0 && (
              <div className="mt-2 flex justify-between gap-1 border-t border-dashed border-slate-200 pt-2">
                {layout.backSeats.map((num) => (
                  <SeatBox key={num} number={num} filled={num <= occupiedOnThisUnit} catalogMode={isCatalog} />
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Legend Footer */}
      <div className="flex flex-wrap items-center justify-center gap-3 border-t border-slate-100 bg-slate-50 px-3 py-2 text-[10px] font-semibold text-slate-600">
        {isCatalog ? (
          <>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded border border-blue-400 bg-blue-100" /> Formasi 2–2 ({capacity} Seat)
            </span>
            {layout.backSeats.length > 0 && (
              <span className="inline-flex items-center gap-1.5 text-slate-500">
                • {layout.backSeats.length} Seat Belakang
              </span>
            )}
            {hasToilet && (
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded border border-sky-400 bg-sky-100" /> Toilet Kabin
              </span>
            )}
          </>
        ) : (
          <>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded bg-blue-600" /> Terisi ({occupiedOnThisUnit})
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded border border-slate-300 bg-white" /> Kosong ({Math.max(0, capacity - occupiedOnThisUnit)})
            </span>
            {hasToilet && (
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded border border-sky-400 bg-sky-100" /> Toilet
              </span>
            )}
          </>
        )}
      </div>
    </div>
  );
}

export default memo(BusSeatMap);
