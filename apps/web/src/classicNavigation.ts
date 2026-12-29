import { BookOpen, House, ListOrdered, Shirt, SlidersHorizontal, Swords } from 'lucide-react';

// Classic keeps the bracket in Matchups and the player pool in Draft.
export function classicNavigation(commissioner: boolean) {
  return [
    { id: 'home', text: 'League', Icon: House },
    { id: 'matchups', text: 'Matchups', Icon: Swords },
    { id: 'teams', text: 'Teams', Icon: Shirt },
    { id: 'draft', text: 'Draft', Icon: ListOrdered },
    { id: 'setup', text: commissioner ? 'Settings' : 'Rules', Icon: commissioner ? SlidersHorizontal : BookOpen },
  ] as const;
}
