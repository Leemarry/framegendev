import { useCallback, useEffect, useRef, useState } from "react";
import type { DocumentResourceSelectedAudio } from "@/domains/documents/components/DocumentResourceCards";
import { useToast } from "@/hooks/useToast";

export const useDocumentResourceAudioPreview = (open: boolean) => {
	const audioRef = useRef<HTMLAudioElement | null>(null);
	const [playingAudioKey, setPlayingAudioKey] = useState("");
	const toast = useToast();
	const stopAudioPreview = useCallback((targetKey?: string) => {
		audioRef.current?.pause();
		if (audioRef.current) audioRef.current.onended = null;
		audioRef.current = null;
		setPlayingAudioKey((current) => (!targetKey || current === targetKey ? "" : current));
	}, []);
	const toggleAudioPreview = useCallback(
		(audio: DocumentResourceSelectedAudio) => {
			if (!audio.src) return;
			if (playingAudioKey === audio.key) return stopAudioPreview(audio.key);
			stopAudioPreview();
			const player = new Audio(audio.src);
			player.onended = () => {
				if (audioRef.current !== player) return;
				audioRef.current = null;
				setPlayingAudioKey((current) => (current === audio.key ? "" : current));
			};
			audioRef.current = player;
			void player
				.play()
				.then(() => {
					if (audioRef.current === player) setPlayingAudioKey(audio.key);
				})
				.catch(() => {
					if (audioRef.current !== player) return;
					audioRef.current = null;
					setPlayingAudioKey("");
					toast.error("音频播放失败，请检查音频素材。");
				});
		},
		[playingAudioKey, stopAudioPreview, toast],
	);
	useEffect(() => {
		if (!open) stopAudioPreview();
	}, [open, stopAudioPreview]);
	useEffect(
		() => () => {
			audioRef.current?.pause();
			if (audioRef.current) audioRef.current.onended = null;
			audioRef.current = null;
		},
		[],
	);
	return { playingAudioKey, toggleAudioPreview };
};
