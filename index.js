require("dotenv").config();

const fs = require("node:fs");
const path = require("node:path");
const {
  Client, GatewayIntentBits, REST, Routes,
  SlashCommandBuilder, PermissionFlagsBits,
  EmbedBuilder, ActionRowBuilder, ButtonBuilder,
  ButtonStyle, AttachmentBuilder
} = require("discord.js");

const TOKEN = process.env.DISCORD_TOKEN;
const CLIENT_ID = process.env.CLIENT_ID;
if (!TOKEN || !CLIENT_ID) {
  throw new Error("Missing DISCORD_TOKEN or CLIENT_ID in environment variables.");
}

const DATA_FILE = path.join(__dirname, "poll-data.json");
const options = [
  { name: "FRESIAN", file: "option1.png", mime: "image/png" },
  { name: "REPUBLIC OF LEGENDS", file: "option2.jpg", mime: "image/jpeg" },
  { name: "ISSUBA – إيسوبا", file: "option3.png", mime: "image/png" }
];

function loadData() {
  try {
    return JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
  } catch {
    return { activePoll: null };
  }
}
function saveData(data) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
}
let data = loadData();

const client = new Client({ intents: [GatewayIntentBits.Guilds] });

const commands = [
  new SlashCommandBuilder()
    .setName("poll")
    .setDescription("نشر تصويت اختيار اسم سيرفر RedM مع الصور ومنشن الجميع")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
  new SlashCommandBuilder()
    .setName("close-poll")
    .setDescription("إغلاق التصويت الحالي وإعلان النتيجة")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
].map(c => c.toJSON());

async function registerCommands() {
  const rest = new REST({ version: "10" }).setToken(TOKEN);
  await rest.put(Routes.applicationCommands(CLIENT_ID), { body: commands });
  console.log("Slash commands registered.");
}

function counts() {
  const result = [0, 0, 0];
  const votes = data.activePoll?.votes || {};
  for (const choice of Object.values(votes)) {
    if (Number.isInteger(choice) && choice >= 0 && choice < 3) result[choice]++;
  }
  return result;
}

function makeEmbeds() {
  const c = counts();
  return options.map((opt, i) =>
    new EmbedBuilder()
      .setColor(0xD6A51D)
      .setTitle(`${i + 1}. ${opt.name}`)
      .setImage(`attachment://${opt.file}`)
      .setFooter({ text: `عدد الأصوات: ${c[i]}` })
  );
}

function makeButtons(disabled = false) {
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("vote_0").setLabel("التصويت لـ FRESIAN").setStyle(ButtonStyle.Primary).setDisabled(disabled),
    new ButtonBuilder().setCustomId("vote_1").setLabel("التصويت لـ ROL").setStyle(ButtonStyle.Primary).setDisabled(disabled),
    new ButtonBuilder().setCustomId("vote_2").setLabel("التصويت لـ ISSUBA").setStyle(ButtonStyle.Primary).setDisabled(disabled)
  );
  return [row];
}

async function refreshPoll(channel) {
  const poll = data.activePoll;
  if (!poll) return;
  const message = await channel.messages.fetch(poll.messageId);
  const files = options.map(o => new AttachmentBuilder(path.join(__dirname, "images", o.file), { name: o.file }));
  await message.edit({
    embeds: makeEmbeds(),
    components: makeButtons(poll.closed),
    files
  });
}

client.once("ready", async () => {
  console.log(`Logged in as ${client.user.tag}`);
  try {
    await registerCommands();
  } catch (err) {
    console.error("Command registration failed:", err);
  }
});

client.on("interactionCreate", async interaction => {
  try {
    if (interaction.isChatInputCommand()) {
      if (interaction.commandName === "poll") {
        if (data.activePoll && !data.activePoll.closed) {
          return interaction.reply({ content: "يوجد تصويت مفتوح بالفعل. أغلقه أولاً باستخدام /close-poll.", ephemeral: true });
        }
        const files = options.map(o => new AttachmentBuilder(path.join(__dirname, "images", o.file), { name: o.file }));
        const pollMessage = await interaction.channel.send({
          content: "@everyone\n🗳️ **تصويت اختيار الاسم الرسمي لسيرفر RedM**\n\nشاهدوا التصاميم الثلاثة وصوّتوا للاسم الذي تفضلونه. التصويت مفتوح بدون مدة، ويمكنكم تغيير اختياركم حتى إغلاقه.",
          allowedMentions: { parse: ["everyone"] },
          embeds: options.map((opt, i) =>
            new EmbedBuilder().setColor(0xD6A51D).setTitle(`${i + 1}. ${opt.name}`).setImage(`attachment://${opt.file}`).setFooter({ text: "عدد الأصوات: 0" })
          ),
          files,
          components: makeButtons(false)
        });
        data.activePoll = { channelId: interaction.channelId, messageId: pollMessage.id, votes: {}, closed: false };
        saveData(data);
        return interaction.reply({ content: "تم نشر التصويت بالصور ومنشن الجميع.", ephemeral: true });
      }

      if (interaction.commandName === "close-poll") {
        if (!data.activePoll || data.activePoll.closed) {
          return interaction.reply({ content: "ما فيه تصويت مفتوح حالياً.", ephemeral: true });
        }
        const poll = data.activePoll;
        poll.closed = true;
        saveData(data);
        const channel = await client.channels.fetch(poll.channelId);
        await refreshPoll(channel);
        const c = counts();
        const max = Math.max(...c);
        const winners = options.filter((_, i) => c[i] === max).map(o => o.name);
        const summary = options.map((o, i) => `**${o.name}:** ${c[i]} صوت`).join("\n");
        await channel.send(`🔒 **تم إغلاق التصويت!**\n${summary}\n\n${winners.length === 1 ? `🏆 الفائز: **${winners[0]}**` : `🤝 تعادل بين: **${winners.join("، ")}**`}`);
        return interaction.reply({ content: "تم إغلاق التصويت وإعلان النتيجة.", ephemeral: true });
      }
    }

    if (interaction.isButton() && interaction.customId.startsWith("vote_")) {
      if (!data.activePoll || data.activePoll.closed || interaction.message.id !== data.activePoll.messageId) {
        return interaction.reply({ content: "هذا التصويت مغلق أو غير متاح.", ephemeral: true });
      }
      const choice = Number(interaction.customId.split("_")[1]);
      if (!Number.isInteger(choice) || choice < 0 || choice > 2) return;
      const previous = data.activePoll.votes[interaction.user.id];
      data.activePoll.votes[interaction.user.id] = choice;
      saveData(data);
      await refreshPoll(interaction.channel);
      const msg = previous === undefined
        ? `تم تسجيل تصويتك لـ **${options[choice].name}**.`
        : `تم تغيير تصويتك إلى **${options[choice].name}**.`;
      return interaction.reply({ content: msg, ephemeral: true });
    }
  } catch (err) {
    console.error(err);
    if (interaction.isRepliable() && !interaction.replied && !interaction.deferred) {
      await interaction.reply({ content: "حدث خطأ أثناء تنفيذ العملية. راجع سجل البوت.", ephemeral: true }).catch(() => {});
    }
  }
});

client.login(TOKEN);
