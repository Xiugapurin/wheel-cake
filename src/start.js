// The game is imported only once it is going to run, so a phone downloads none of it.
const begin = () => import('./main.js');
const notice = document.getElementById('notice');

if (matchMedia('(pointer: coarse)').matches) {
  document.getElementById('loading').classList.add('blocked');
  notice.hidden = false;
  notice.querySelector('button').addEventListener('click', () => {
    document.getElementById('loading').classList.remove('blocked');
    notice.hidden = true;
    begin();
  }, { once: true });
} else begin();
