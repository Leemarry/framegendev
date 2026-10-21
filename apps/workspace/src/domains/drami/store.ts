import { useMemo } from "react";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { defaultPetId, findPet, resolvePets } from "./pets/registry";
import type { PetDefinition } from "./pets/types";

/**
 * Drami 电子小宠物的偏好：哪一只是主使用的，以及用户导入的宠物包。
 *
 * 导入的宠物包原样保存，解析不了的条目不删除（宁可界面上提示，也不静默
 * 丢掉用户的宠物），解析由 `resolvePets` 负责。
 */
interface DramiPetState {
	activePetId: string;
	importedPets: PetDefinition[];
	setActivePet: (id: string) => void;
	addPet: (pet: PetDefinition) => void;
	removePet: (id: string) => void;
}

const dramiPetStoreKey = "drami-pet.v1";

export const useDramiPetStore = create<DramiPetState>()(
	persist(
		(set) => ({
			activePetId: defaultPetId,
			importedPets: [],
			setActivePet: (id) => set({ activePetId: id }),
			addPet: (pet) =>
				set((state) => ({
					importedPets: [...state.importedPets.filter((item) => item.id !== pet.id), pet],
					activePetId: pet.id,
				})),
			removePet: (id) =>
				set((state) => ({
					importedPets: state.importedPets.filter((item) => item.id !== id),
					activePetId: state.activePetId === id ? defaultPetId : state.activePetId,
				})),
		}),
		{
			name: dramiPetStoreKey,
			storage: createJSONStorage(() => localStorage),
			version: 1,
			partialize: (state) => ({
				activePetId: state.activePetId,
				importedPets: state.importedPets,
			}),
			merge: (persisted, current) => {
				const state =
					(persisted as Partial<Pick<DramiPetState, "activePetId" | "importedPets">> | undefined) ??
					{};
				return {
					...current,
					activePetId:
						typeof state.activePetId === "string" && state.activePetId.trim()
							? state.activePetId
							: current.activePetId,
					importedPets: Array.isArray(state.importedPets) ? state.importedPets : [],
				};
			},
		},
	),
);

/** 内置宠物 + 可读的导入宠物；`invalidCount` 用于界面如实提示。 */
export const useDramiPets = (): { pets: PetDefinition[]; invalidCount: number } => {
	const importedPets = useDramiPetStore((state) => state.importedPets);
	return useMemo(() => resolvePets(importedPets), [importedPets]);
};

/** 主使用的电子小宠物。 */
export const useActiveDramiPet = (): PetDefinition => {
	const activePetId = useDramiPetStore((state) => state.activePetId);
	const { pets } = useDramiPets();
	return findPet(activePetId, pets);
};

/** 指定宠物；未指定时用主使用的宠物。 */
export const useDramiPet = (petId?: string): PetDefinition => {
	const activePet = useActiveDramiPet();
	const { pets } = useDramiPets();
	return petId ? findPet(petId, pets) : activePet;
};
