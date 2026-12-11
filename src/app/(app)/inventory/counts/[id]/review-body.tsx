import { CircleCheck, ClipboardList, Scale, TrendingDown } from "lucide-react";
import { NumberCard } from "@/components/number-card";
import { countTotals, countValue, reviewOrder } from "@/lib/count-rules";
import type { CountLine, MissingPile } from "@/lib/counts";
import { moneyCard } from "@/lib/format";
import type { Dates } from "@/lib/dates";
import { fill, type Messages } from "@/lib/i18n";
import { MissingList, ReviewTable } from "../count-ui";

// What a count found (T18): number cards, then counted vs the books for each
// line (differences first), then what has stock but wasn't counted. Used by
// the review (before sending) and by the count's page once it is sent.

export function ReviewBody({ lines, missing, place, costs, dates, messages }: {
  lines: CountLine[];
  /** null once the count is closed (nothing to compare with any more). */
  missing: MissingPile[] | null;
  place: string;
  /** Prem Sir only. */
  costs: ReadonlyMap<string, number | null> | null;
  dates: Dates;
  messages: Messages;
}) {
  const text = messages.counts;
  const totals = countTotals(lines);
  const value = costs ? countValue(lines, costs) : null;
  const n = (v: number) => v.toLocaleString("en-IN");
  return (
    <>
      <div className="grid grid-cols-2 gap-3 md:gap-3.5 xl:grid-cols-4">
        <NumberCard icon={ClipboardList} label={text.countedCard} value={n(totals.lines)} tone="green" note={fill(text.countedNote, { pieces: n(totals.pieces) })} />
        <NumberCard icon={CircleCheck} label={text.matchCard} value={n(totals.matching)} tone="blue" />
        <NumberCard icon={Scale} label={text.differCard} value={n(totals.differing)} tone="sand"
          note={fill(text.differNote, { extra: n(totals.extra), missing: n(totals.missing) })} />
        {value && (
          <NumberCard
            icon={TrendingDown} label={text.valueCard} tone="sage"
            value={`${value.net < 0 ? "−" : value.net > 0 ? "+" : ""}${moneyCard(Math.abs(value.net))}`}
            note={value.noCost ? fill(text.noCostNote, { count: value.noCost }) : fill(text.valueNote, { amount: moneyCard(value.missing) })}
          />
        )}
      </div>

      <section aria-labelledby="count-lines" className="mt-4 rounded-card bg-surface p-4 shadow-card md:p-5">
        <h2 id="count-lines" className="text-heading">{text.linesReview}</h2>
        {lines.length === 0 ? (
          <p className="mt-1 text-body-sm text-text-muted">{text.nothingCounted}</p>
        ) : (
          <ReviewTable lines={[...lines].sort(reviewOrder)} costs={costs} dates={dates} text={text} stock={messages.stock} />
        )}
      </section>

      {missing && <MissingList piles={missing} place={place} dates={dates} text={text} stock={messages.stock} />}
    </>
  );
}
