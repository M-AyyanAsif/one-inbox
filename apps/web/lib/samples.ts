import type { MessageChannel } from '@one-inbox/shared';

export interface SamplePreset {
  label: string;
  channel: Extract<MessageChannel, 'whatsapp' | 'sms' | 'email'>;
  sender: string;
  text: string;
}

export const SAMPLE_MESSAGES: SamplePreset[] = [
  {
    label: 'Sample 1',
    channel: 'whatsapp',
    sender: 'Imran - Rehmat Estate',
    text: 'AoA sir. Plot A-118 5 marla book kar dein. Client: Usman Tariq 0321-4455667. Price 44 lac, token 3 lac cash. 3 saal ki installments. Rehmat Estate - Imran',
  },
  {
    label: 'Sample 2',
    channel: 'whatsapp',
    sender: '+92-300-5550133',
    text: 'Salam, plot A-133. Maine 5 Dec ko installment jama karwa di thi phir bhi late fee lagi hai. Aur gali ki street light 1 hafte se band hai.',
  },
  {
    label: 'Sample 3',
    channel: 'sms',
    sender: '+92-321-5550117',
    text: 'B-117 owner Zubair Ahmed, 3 installments due. 25 Dec tak 1 lakh dene ka wada kiya hai, baqi January mein.',
  },
  {
    label: 'Sample 4',
    channel: 'email',
    sender: 'ahmed.raza@example.com',
    text: 'Hi, saw your ad for 5 marla plots. Budget around 40 lakh. Please call 0312-9988776. - Ahmed Raza',
  },
  {
    label: 'Sample 5',
    channel: 'whatsapp',
    sender: 'Caller',
    text: 'Unhein Block C mein... nahi nahi, Block D mein 10 marla chahiye, budget 75 se 80 lac.',
  },
];
