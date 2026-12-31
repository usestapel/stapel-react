/**
 * The quote's content — thumbnail, author and one line — drawn the same way
 * inside a reply's bubble and in the reply strip above the composer, so the
 * strip shows exactly what the sent reply will show.
 */
import type { ReactElement } from "react";
import { useT, useTPlural } from "@stapel/core";
import { Image } from "@stapel/image";
import { attachmentToImage } from "../model/attachments.js";
import { useChatRuntime } from "../model/context.js";
import { chatQuoteLine } from "../model/quotes.js";
import type { ChatQuote, ChatQuoteWords } from "../model/quotes.js";
import { chatClass } from "./chatSkin.js";
import { useApiBase } from "./useApiBase.js";

export function QuoteContent(props: {
  readonly quote: ChatQuote;
  /** The original's author, already named; `null` when the original is not loaded. */
  readonly author: string | null;
  /** The thread's conversation and names, for a quoted system line. */
  readonly words?: Pick<ChatQuoteWords, "conversation" | "nameOf">;
}): ReactElement {
  const t = useT();
  const tPlural = useTPlural();
  const base = useApiBase();
  const { slots } = useChatRuntime();
  const { quote } = props;
  const line = chatQuoteLine(quote, t, tPlural, {
    ...props.words,
    ...(slots.systemLine !== undefined ? { systemLine: slots.systemLine } : {}),
  });
  return (
    <>
      {quote.thumbnail === null ? null : (
        <span className={chatClass.quoteThumb} data-testid="chat-quote-thumb" aria-hidden="true">
          <Image
            meta={attachmentToImage(quote.thumbnail, base)}
            alt=""
            fit="cover"
            style={{ width: "100%", height: "100%", display: "block" }}
          />
        </span>
      )}
      <span className={chatClass.quoteBody}>
        {props.author === null ? null : (
          <span className={chatClass.quoteAuthor} data-testid="chat-quote-author">
            {props.author}
          </span>
        )}
        <span className={chatClass.quoteLine} data-testid="chat-quote-line" data-state={quote.state}>
          {line.label}
          {line.detail === null ? null : (
            <span className={chatClass.quoteDetail} data-testid="chat-quote-detail">
              {line.detail}
            </span>
          )}
        </span>
      </span>
    </>
  );
}
