import { ArrowLeft } from "lucide-react";
import type React from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/shared/components/ui/button";
import { useWorkModeStore } from "@/lib/stores/work-mode";

/**
 * 创作区页面左上角的返回入口。
 *
 * `/toolbox` 及其下面的工具页（风格反推等）不属于项目管理，侧栏只负责切功能，
 * 不会给出「离开这里」的动作。所以每个创作页自带一个明确的返回：
 * 工具页回创作首页，创作首页回项目管理。
 *
 * 只做导航，不碰生成状态——切页不等于取消任务（见 ADR 0009）。
 */
export const StudioBackLink: React.FC<{
	/** 回到哪一层：工具页回创作首页，创作首页回项目管理。 */
	to?: "projects" | "toolbox";
}> = ({ to = "toolbox" }) => {
	const navigate = useNavigate();
	const setWorkMode = useWorkModeStore((state) => state.setMode);
	const backToProjects = to === "projects";

	const goBack = () => {
		if (backToProjects) {
			setWorkMode("agent");
			navigate("/");
			return;
		}
		navigate("/toolbox");
	};

	return (
		<div className="flex justify-start">
			<Button
				type="button"
				variant="ghost"
				size="sm"
				className="-ml-2 text-muted-foreground hover:text-foreground"
				onClick={goBack}
			>
				<ArrowLeft />
				<span>{backToProjects ? "返回项目管理" : "返回创作"}</span>
			</Button>
		</div>
	);
};
