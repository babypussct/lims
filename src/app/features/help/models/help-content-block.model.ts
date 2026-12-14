export interface HelpParagraphBlock {
  type: 'paragraph';
  text: string;
}

export interface HelpHeadingBlock {
  type: 'heading';
  id: string;
  text: string;
  level?: 2 | 3;
}

export interface HelpStepsBlock {
  type: 'steps';
  title?: string;
  items: readonly string[];
}

export interface HelpListBlock {
  type: 'list';
  title?: string;
  items: readonly string[];
}

export interface HelpCalloutBlock {
  type: 'note' | 'warning' | 'tip';
  title?: string;
  text: string;
}

export interface HelpTableBlock {
  type: 'table';
  headers: readonly string[];
  rows: readonly (readonly string[])[];
}

export interface HelpFaqItem {
  question: string;
  answer: string;
}

export interface HelpFaqBlock {
  type: 'faq';
  items: readonly HelpFaqItem[];
}

export interface HelpActionBlock {
  type: 'action';
  label: string;
  description?: string;
  route: string;
  icon?: string;
}

export interface HelpImageBlock {
  type: 'image';
  src: string;
  alt: string;
  caption?: string;
}

export interface HelpRelatedBlock {
  type: 'related';
  title?: string;
  articleIds: readonly string[];
}

export interface HelpVideoBlock {
  type: 'video';
  title: string;
  url: string;
  caption?: string;
}

export type HelpContentBlock =
  | HelpParagraphBlock
  | HelpHeadingBlock
  | HelpStepsBlock
  | HelpListBlock
  | HelpCalloutBlock
  | HelpTableBlock
  | HelpFaqBlock
  | HelpActionBlock
  | HelpImageBlock
  | HelpRelatedBlock
  | HelpVideoBlock;
