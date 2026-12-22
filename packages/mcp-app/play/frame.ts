/**
 * A frame's address as H5P.IFrameEmbed reads it, its character references decoded by the page's own
 * parser. The player's filter leaves the type no tag to parse, so none is parsed here: `<` is escaped.
 */
export const frameRead = (text: string): string => new DOMParser().parseFromString(text.replace(/</g, '&lt;'), 'text/html').documentElement.textContent ?? ''
