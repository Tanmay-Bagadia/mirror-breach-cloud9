import { mountBoard } from './ui/board';

if (new URLSearchParams(window.location.search).get('mode') === 'board') {
  mountBoard(document.body);
} else {
  void import('./main');
}