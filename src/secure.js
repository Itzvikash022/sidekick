import * as SS from 'expo-secure-store';
export const getPin = () => SS.getItemAsync('lm_pin');
export const setPin = (v) => SS.setItemAsync('lm_pin', v);
export const getKey = () => SS.getItemAsync('lm_gemini_key');
export const setKey = (v) => SS.setItemAsync('lm_gemini_key', v);
export const delKey = () => SS.deleteItemAsync('lm_gemini_key');
