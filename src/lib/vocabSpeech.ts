"use client";

import { useEffect, useState } from "react";

const audioUrlCache = new Map<string, string | null>();
let activeAudio: HTMLAudioElement | null = null;
let activePlaybackId = 0;
let currentSpeakingWord: string | null = null;
const speakingListeners = new Set<(word: string | null) => void>();

function setSpeakingWord(word: string | null) {
  currentSpeakingWord = word;
  speakingListeners.forEach((listener) => listener(word));
}

/**
 * Returns the word currently being pronounced (lowercased), or null.
 * Lets any speaker button animate and highlight while active.
 */
export function useSpeakingWord(): string | null {
  const [speaking, setSpeaking] = useState<string | null>(currentSpeakingWord);
  useEffect(() => {
    speakingListeners.add(setSpeaking);
    setSpeaking(currentSpeakingWord);
    return () => {
      speakingListeners.delete(setSpeaking);
    };
  }, []);
  return speaking;
}

/**
 * Picks the clearest natural English voice available in the browser
 * instead of relying on the OS default (which is often thin or pitchy).
 */
function pickClearEnglishVoice(
  voices: SpeechSynthesisVoice[],
): SpeechSynthesisVoice | null {
  if (!voices.length) return null;

  const preferredNames = [
    "samantha",
    "daniel",
    "karen",
    "moira",
    "rishi",
    "google us english",
    "google uk english male",
    "google uk english female",
    "microsoft aria",
    "microsoft jenny",
    "microsoft guy",
    "alex",
    "serena",
    "tessa",
  ];

  const englishVoices = voices.filter((v) =>
    v.lang.toLowerCase().startsWith("en"),
  );
  if (!englishVoices.length) return null;

  for (const name of preferredNames) {
    const match = englishVoices.find((v) =>
      v.name.toLowerCase().includes(name),
    );
    if (match) return match;
  }

  // Prefer natural/neural/local English voices over novelty voices
  const natural = englishVoices.find((v) =>
    /(natural|neural|enhanced|premium|studio)/i.test(v.name),
  );
  if (natural) return natural;

  return (
    englishVoices.find((v) => v.lang.toLowerCase() === "en-in") ||
    englishVoices.find((v) => v.lang.toLowerCase() === "en-gb") ||
    englishVoices.find((v) => v.lang.toLowerCase() === "en-us") ||
    englishVoices[0]
  );
}

function speakWithSynthesis(word: string): boolean {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    return false;
  }
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(word);
    const voices = window.speechSynthesis.getVoices();
    const chosen = pickClearEnglishVoice(voices);
    if (chosen) {
      utterance.voice = chosen;
      utterance.lang = chosen.lang;
    } else {
      utterance.lang = "en-US";
    }
    utterance.volume = 1.0;
    utterance.rate = 0.85;
    utterance.pitch = 0.92;
    const key = word.toLowerCase();
    setSpeakingWord(key);
    utterance.onend = () => {
      if (currentSpeakingWord === key) setSpeakingWord(null);
    };
    utterance.onerror = () => {
      if (currentSpeakingWord === key) setSpeakingWord(null);
    };
    window.speechSynthesis.speak(utterance);
    return true;
  } catch {
    return false;
  }
}

async function fetchDictionaryAudioUrl(word: string): Promise<string | null> {
  const key = word.toLowerCase();
  if (audioUrlCache.has(key)) {
    return audioUrlCache.get(key) ?? null;
  }
  try {
    const res = await fetch(
      `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(key)}`,
      { signal: AbortSignal.timeout(4000) },
    );
    if (!res.ok) {
      audioUrlCache.set(key, null);
      return null;
    }
    const data = await res.json();
    const phonetics: Array<{ audio?: string }> =
      (Array.isArray(data) && data[0]?.phonetics) || [];
    const url = phonetics.find((p) => p?.audio && p.audio.trim())?.audio || null;
    audioUrlCache.set(key, url);
    return url;
  } catch {
    audioUrlCache.set(key, null);
    return null;
  }
}

/**
 * Pronounces a vocabulary word using recorded native dictionary audio first
 * (full volume, clear, natural), falling back to a warmer selected Web Speech voice.
 */
export function speakVocabWord(word: string): boolean {
  if (typeof window === "undefined") return false;
  const clean = word.trim();
  if (!clean) return false;

  if (activeAudio) {
    try {
      activeAudio.pause();
      activeAudio.currentTime = 0;
    } catch {}
    activeAudio = null;
  }
  if ("speechSynthesis" in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {}
  }

  const key = clean.toLowerCase();
  const playbackId = ++activePlaybackId;
  setSpeakingWord(key);

  void fetchDictionaryAudioUrl(clean).then((audioUrl) => {
    // Ignore stale response if user clicked another word meanwhile
    if (playbackId !== activePlaybackId) return;
    if (audioUrl) {
      const audio = new Audio(audioUrl);
      audio.volume = 1.0;
      activeAudio = audio;
      let fellBack = false;
      const fallbackOnce = () => {
        if (fellBack || playbackId !== activePlaybackId) return;
        fellBack = true;
        activeAudio = null;
        speakWithSynthesis(clean);
      };
      audio.onended = () => {
        if (playbackId !== activePlaybackId) return;
        activeAudio = null;
        setSpeakingWord(null);
      };
      audio.onerror = fallbackOnce;
      audio.play().catch(fallbackOnce);
      return;
    }
    speakWithSynthesis(clean);
  });

  return true;
}

export function isSpeechSupported(): boolean {
  return typeof window !== "undefined";
}
