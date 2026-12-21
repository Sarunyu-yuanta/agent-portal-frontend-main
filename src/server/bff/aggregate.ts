import "server-only";
import { reportError } from "@/lib/report-error";

type Settled<T extends Record<string, Promise<unknown>>> = {
  /** Each part's value, `undefined` where that part failed. */
  values: { [K in keyof T]: Awaited<T[K]> | undefined };
  /** Names of the parts that failed — the contract's `unavailable[]`. */
  unavailable: (keyof T & string)[];
};

/**
 * Runs the side calls of an aggregate endpoint in parallel and keeps going
 * when some fail (conventions, BFF "Partial failure"): the screen shows an
 * error only for the parts named in `unavailable`.
 *
 * The part the page cannot exist without should be awaited separately, so
 * its failure fails the whole call.
 */
export async function settle<T extends Record<string, Promise<unknown>>>(
  parts: T,
): Promise<Settled<T>> {
  const names = Object.keys(parts) as (keyof T & string)[];
  const results = await Promise.allSettled(names.map((name) => parts[name]));
  const values = {} as Settled<T>["values"];
  const unavailable: Settled<T>["unavailable"] = [];
  results.forEach((result, i) => {
    const name = names[i] as keyof T & string;
    if (result.status === "fulfilled") {
      values[name] = result.value as Awaited<T[typeof name]>;
    } else {
      values[name] = undefined;
      unavailable.push(name);
      reportError(`[bff] part unavailable: ${name}`, result.reason);
    }
  });
  return { values, unavailable };
}
