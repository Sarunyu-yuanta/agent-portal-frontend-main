/**
 * The search box's wrapper in every Order Management panel toolbar, and in the
 * skeleton that stands in for one — kept as one string so the loading bar and
 * the real box can't drift to different widths. On the wrapper, not the
 * component: system-one's own `.w-full` outranks a width set on `SearchInput`.
 */
export const ORDER_SEARCH_BOX = "min-w-0 flex-1 lg:w-[320px] lg:flex-none";
