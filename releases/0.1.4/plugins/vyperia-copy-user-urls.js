// @description Port to Discord Phoenix (Rust). Original by castdrian (https://discord.com/users/224617799434108928).
// @author Vyperia
// @version 0.1.0
// @enabled false

function profile(id        ) {
  return /^\d{17,20}$/.test(id) ? `https://discord.com/users/${id}` : null;
}

const remove = phoenix.ui.addMessageAction({
  label: "Copy user URL",
  visible: ({ message }) => Boolean(message?.author?.id && profile(message.author.id)),
  onPress: ({ message }) => {
    const url = message?.author?.id && profile(message.author.id);
    if (!url) return;
    phoenix.ui.copy(url);
    phoenix.ui.toast("User URL copied");
  },
});
phoenix.onUnload(remove);
