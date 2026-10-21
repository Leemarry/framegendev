import type { PetPaint, PetPalette, PetShape } from "./types";

export interface PetPaintIds {
	bodyGradient: string;
	bodyInner: string;
	glass: string;
}

/** 把宠物包里的填充关键字解析成当前姿态的真实颜色或渐变引用。 */
export const resolvePetPaint = (
	paint: PetPaint | undefined,
	palette: PetPalette,
	ids: PetPaintIds,
): string => {
	if (!paint) return "none";
	if (typeof paint === "string") {
		switch (paint) {
			case "bodyGradient":
				return `url(#${ids.bodyGradient})`;
			case "bodyInner":
				return `url(#${ids.bodyInner})`;
			case "glass":
				return `url(#${ids.glass})`;
			case "eye":
				return palette.eye;
			case "aura":
				return palette.aura;
			default:
				return "none";
		}
	}
	return paint.color;
};

const paintOpacity = (paint: PetPaint | undefined): number | undefined =>
	paint && typeof paint === "object" ? paint.opacity : undefined;

export function PetShapeNode({
	shape,
	palette,
	ids,
}: {
	shape: PetShape;
	palette: PetPalette;
	ids: PetPaintIds;
}) {
	const fill = resolvePetPaint(shape.fill, palette, ids);
	const stroke = shape.stroke ? resolvePetPaint(shape.stroke, palette, ids) : undefined;
	const shared = {
		fill,
		fillOpacity: paintOpacity(shape.fill),
		stroke,
		strokeOpacity: paintOpacity(shape.stroke),
		strokeWidth: shape.strokeWidth,
		strokeLinecap: "round" as const,
	};

	if (shape.kind === "ellipse")
		return <ellipse cx={shape.cx} cy={shape.cy} rx={shape.rx} ry={shape.ry} {...shared} />;
	return <path d={shape.d} {...shared} />;
}
