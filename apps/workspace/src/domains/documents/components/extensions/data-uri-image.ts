import { Extension, type MarkdownToken } from "@tiptap/core";

const dataUriImagePattern =
	/^!\[([^\]\n]*)\]\((?:<(data:image\/[^\s>\n]+)>|(data:image\/[^\s)\n]+))(?:\s+(?:"([^"\n]*)"|'([^'\n]*)'|\(([^)\n]*)\)))?\)[ \t]*(?:\n+|$)/;

/**
 * Consume image lines whose source is a data URI before marked's block
 * tokenizers inspect them. Very large embedded images otherwise overflow
 * marked's setext-heading regex stack before the default image parser runs.
 */
export const DataUriImage = Extension.create({
	name: "dataUriImage",

	markdownTokenName: "dataUriImage",

	markdownTokenizer: {
		name: "dataUriImage",
		level: "block",
		start(src: string) {
			const index = src.search(/(?:^|\n)!\[[^\]\n]*\]\(<?data:image\//);
			return index < 0 ? -1 : src[index] === "\n" ? index + 1 : index;
		},
		tokenize(src: string) {
			const match = dataUriImagePattern.exec(src);
			if (!match) return undefined;

			return {
				type: "dataUriImage",
				raw: match[0],
				href: match[2] ?? match[3],
				text: match[1],
				title: match[4] ?? match[5] ?? match[6],
			};
		},
	},

	parseMarkdown(token: MarkdownToken, helpers) {
		return helpers.createNode("image", {
			src: token.href,
			alt: token.text,
			title: token.title,
		});
	},
});
