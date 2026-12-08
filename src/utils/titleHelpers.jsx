import React from 'react';

/**
 * Utility to extract and display only the chosen unit/size near product price.
 * Filters out raw unselected comma/pipe-separated multi-variant strings (e.g. "s, l, m" -> "").
 */
export const getSelectedUnitDisplay = (item) => {
    if (!item) return '';
    const sel = item.selectedMention || item.selectedUnit;
    if (sel && typeof sel === 'string') {
        const trimmed = sel.trim();
        if (trimmed && !/[,|]/.test(trimmed)) return trimmed;
    }
    const raw = item.unit || item.mention || item.weight || item.product?.unit || '';
    if (!raw || typeof raw !== 'string') return '';
    const trimmedRaw = raw.trim();
    // Multi-option strings should not be rendered as a single unit
    if (/[,|]/.test(trimmedRaw)) return '';
    return trimmedRaw;
};

/**
 * Utility to parse and render bilingual product and ads titles.
 * Example input:
 * - "Chicken Kothu Parotta (சிக்கன் கொத்து பரோட்டா)"
 * - "Chapati [2*] (சப்பாத்தி)"
 * - "Sweet{ pre book}" or "Sweet(இனிப்பு) { pre book }"
 *
 * Rules:
 * 1. Put the product/ad name in the first line, keeping any [ words ] directly as plain text.
 * 2. Put the round bracket (...) in the second line.
 * 3. If there is no round bracket, the name can occupy and wrap into the second line.
 * 4. Any curly bracket { ... } text is extracted and rendered below the name/bracket as a small white 3D card tag.
 */
export const renderBilingualTitle = (fullTitle, language = '', options = {}) => {
    if (!fullTitle) return '';
    if (typeof fullTitle === 'object' && fullTitle !== null) {
        fullTitle = fullTitle.title || fullTitle.name || fullTitle.adTitle || '';
    }
    if (typeof fullTitle !== 'string') return '';

    const {
        mainClassName = '',
        subClassName
    } = options;

    const resolvedSubClass = subClassName !== undefined ? subClassName : (mainClassName || 'opacity-90 font-medium');

    // Extract any curly bracket tags { ... } cleanly before parsing name & Tamil/bracket line
    const curlyTags = [];
    const processedTitle = fullTitle
        .replace(/\{([^}]*)\}/g, (_, inner) => {
            const cleaned = inner.trim();
            if (cleaned) curlyTags.push(cleaned);
            return '';
        })
        .replace(/\s{2,}/g, ' ')
        .trim();

    const renderCurlyTags = () => {
        if (curlyTags.length === 0) return null;
        return (
            <span className="flex flex-wrap items-center gap-1 mt-1">
                {curlyTags.map((tag, idx) => (
                    <span
                        key={idx}
                        className="inline-flex items-center px-1.5 py-[2.5px] rounded-[5px] bg-gradient-to-b from-white to-gray-50 dark:from-gray-700 dark:to-gray-800 text-gray-800 dark:text-gray-100 text-[9.5px] sm:text-[10px] font-bold tracking-tight leading-none border border-gray-200/90 dark:border-gray-600 shadow-[0_2px_0_#d1d5db,0_2px_4px_rgba(0,0,0,0.06)] dark:shadow-[0_2px_0_#111827] select-none w-fit"
                    >
                        {tag}
                    </span>
                ))}
            </span>
        );
    };

    const bracketIndex = processedTitle.indexOf('(');

    // If NO round bracket: name in first line, and can wrap into second line (line-clamp-2), plus curly tags below
    if (bracketIndex === -1) {
        const multilineMainClass = mainClassName
            .replace(/\btruncate\b/g, '')
            .replace(/\bwhitespace-nowrap\b/g, '')
            .trim();

        return (
            <span className="flex flex-col w-full max-w-full min-w-0">
                <span className={`w-full max-w-full leading-tight ${multilineMainClass}`}>
                    <span className="line-clamp-2 break-words whitespace-normal">{processedTitle}</span>
                </span>
                {renderCurlyTags()}
            </span>
        );
    }

    // Has round bracket: put name in first line, bracket in second line, plus curly tags below
    const namePart = processedTitle.substring(0, bracketIndex).trim();
    let bracketPart = processedTitle.substring(bracketIndex).trim();
    if (!bracketPart.startsWith('(')) {
        bracketPart = `(${bracketPart}`;
    }
    if (!bracketPart.endsWith(')')) {
        bracketPart = `${bracketPart})`;
    }

    const firstLineClass = mainClassName.trim();
    const secondLineClass = resolvedSubClass.trim();

    return (
        <span className="flex flex-col w-full max-w-full min-w-0">
            {/* First line: Product Name (with [ words ] as normal plain text) */}
            <span className={`truncate w-full max-w-full min-w-0 leading-tight block ${firstLineClass}`}>
                {namePart}
            </span>
            {/* Second line: Bracket - strictly truncated to 1 line with ellipsis */}
            <span className={`leading-tight truncate whitespace-nowrap overflow-hidden text-ellipsis w-full block min-w-0 ${secondLineClass}`}>
                {bracketPart}
            </span>
            {renderCurlyTags()}
        </span>
    );
};

/**
 * Resolves the configured button text for an Ad ("Order Now", "Pre Order", or "" for No Button)
 * Supports both modern buttonText field and link-encoded fallback (btn:...)
 */
export const getAdButtonText = (ad) => {
    if (!ad) return '';
    if (ad.buttonText === 'Pre Order' || ad.buttonText === 'Order Now') return ad.buttonText;
    if (ad.link?.startsWith('btn:')) return ad.link.replace('btn:', '');
    if (ad.link === 'Order Now' || ad.link === 'Pre Order') return ad.link;
    if (ad.buttonText === 'none') return '';
    return ad.buttonText || '';
};
