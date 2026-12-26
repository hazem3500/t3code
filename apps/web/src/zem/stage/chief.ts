/**
 * Oz Lab Stage: whether the Chief of Staff chat fills the main area. Opening a thread closes it,
 * and the thread underneath stays mounted.
 */
import { create } from "zustand";

export const useStageChief = create<{ open: boolean }>(() => ({ open: false }));

export const openStageChief = () => useStageChief.setState({ open: true });
export const closeStageChief = () => useStageChief.setState({ open: false });
