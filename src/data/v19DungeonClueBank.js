// Ngân hàng manh mối Bí Cảnh (/dungeon): >2.800 câu manh mối phân loại theo 4 nhóm kết cục
// 90% Manh mối chuẩn • 5% Manh mối nhiễu (mơ hồ) • 5% Manh mối sai lệch (đánh lừa)

const CHEST_PREFIXES = [
  'Linh khí', 'Hương đan dược', 'Ánh kim quang', 'Luồng sinh cơ', 'Hào quang cổ bảo',
  'Sương ngọc ôn hòa', 'Dao động tụ linh', 'Ánh sáng phỉ thúy', 'Khí tức trường sinh', 'Vầng sáng ấm áp',
  'Tia linh lực thuần khiết', 'Hơi ấm thanh tẩy', 'Âm vang ngọc bội', 'Bụi sao lấp lánh',
];
const CHEST_ACTIONS = [
  'rò rỉ qua khe cửa đá', 'tỏa ra từ sâu bên trong', 'nhẹ nhàng quấn quanh bậc thềm', 'phản chiếu trên vách tường ngọc',
  'vờn quanh cổ tự khắc trên vòm', 'thấm đẫm không gian phía trước', 'lay động nhẹ theo nhịp thở', 'ngưng tụ thành giọt linh lộ',
  'lan tỏa mùi hương thanh khiết', 'phát ra tiếng ngân êm dịu', 'soi sáng một góc hành lang tĩnh mịch', 'vẽ nên phù văn hộ mệnh',
  'làm vết thương bỗng dịu lại', 'xua tan hàn khí u ám quanh đây',
];
const CHEST_SUFFIXES = [
  'dường như có bảo rương đang chờ chủ nhân.',
  'rất giống dấu hiệu của mật thất tàng bảo.',
  'hứa hẹn linh dược trị thương và cổ vật.',
  'khiến kinh mạch trong người khẽ rung động dễ chịu.',
  'tựa như có cơ duyên hồi phục nguyên khí.',
  'không hề có sát khí hay bẫy rập ẩn giấu.',
  'gợi nhắc đến kho tàng của tiên nhân để lại.',
  'mang theo cảm giác an tâm hiếm có giữa bí cảnh.',
  'báo hiệu phần thưởng hậu hĩnh phía sau cánh cửa.',
  'tựa như nơi cất giữ rương báu cổ đại.',
  'có thể giúp hồi phục thương thế trước ải cuối.',
  'như đang mời gọi kẻ hữu duyên bước vào.',
  'khiến linh thú đồng hành khẽ reo vui.',
  'mang đậm hơi thở của đan phòng thượng cổ.',
  'là điềm lành rõ rệt trên hành trình thám hiểm.',
];

const MINIBOSS_PREFIXES = [
  'Sát khí ngút trời', 'Tiếng gầm trầm đục', 'Áp lực cảnh giới', 'Uy áp thủ vệ', 'Hàn ý sắc lẹm',
  'Tiếng binh khí va chạm', 'Luồng yêu khí cuồng bạo', 'Bóng dáng khổng lồ', 'Huyết khí nồng đậm', 'Lôi điện lóe sáng',
  'Khí tức cường giả', 'Tiếng bước chân nặng nề', 'Sát ý khóa chặt', 'Ngọn lửa chiến đấu',
];
const MINIBOSS_ACTIONS = [
  'dội thẳng ra từ đại điện phía sau', 'khiến mặt đất dưới chân khẽ rung chuyển', 'làm không khí trở nên đặc quánh',
  'ép bức thần thức của ngươi lùi lại', 'khắc sâu những vết trảm mới trên cột đá', 'cuộn trào như sóng dữ sau cánh cổng',
  'phát ra tiếng rít xé gió đầy khiêu chiến', 'tỏa ra hào quang của kẻ gác đền', 'khiến bụi đá rơi lả tả từ trần hang',
  'báo hiệu một trận ác chiến khó tránh khỏi', 'rung chuyển cả kết giới hành lang', 'làm linh khí xung quanh sôi sục',
  'bùng lên từng đợt chấn động dữ dội', 'gợi lên chiến ý sục sôi trong huyết mạch',
];
const MINIBOSS_SUFFIXES = [
  'chắc chắn có Tinh Anh Thủ Vệ đang trấn giữ.',
  'kẻ thắng sẽ đoạt được chiến lợi phẩm Linh Thạch cực lớn.',
  'ẩn chứa cơ hội săn Tinh Thạch & Đá Khắc Ấn quý hiếm.',
  'là thử thách thực thụ dành cho tu sĩ có thực lực.',
  'nếu hạ gục được đối thủ sẽ tích lũy rất nhiều Linh Thạch.',
  'đằng sau là võ đài của một vị Hộ Pháp Bí Cảnh.',
  'chỉ những ai đủ bản lĩnh mới dám đẩy cửa bước vào.',
  'phần thưởng xứng đáng với máu và mồ hôi bỏ ra.',
  'tiếng gầm ấy không thể nhầm lẫn với cạm bẫy tầm thường.',
  'một cường địch đang chờ người khiêu chiến.',
  'hãy chuẩn bị kỹ sinh lực trước khi đối đầu trực diện.',
  'chiến thắng nơi đây là chìa khóa chạm mốc 4.000 LT.',
  'đối thủ tuy mạnh nhưng kho báu mang theo vô cùng hậu hĩnh.',
  'linh thú cũng cảm nhận được chiến ý từ đối thủ phía trước.',
  'đây đích thị là sào huyệt của Tinh Anh Bí Cảnh.',
];

const NPC_PREFIXES = [
  'Ánh đèn lồng lập lòe', 'Tiếng tụng kinh khe khẽ', 'Mùi trà cổ thụ', 'Giọng nói khàn đục', 'Tiếng bàn tính lách cách',
  'Bóng người áo choàng', 'Khói hương trầm bảng lảng', 'Tiếng ngọc bội va nhẹ', 'Ánh lửa trại yếu ớt', 'Tiếng thở dài cổ xưa',
  'Bức họa tàn hồn', 'Tế đàn nhỏ bằng đá', 'Dấu ấn thương hội', 'Tiếng sáo trúc du dương',
];
const NPC_ACTIONS = [
  'vọng ra từ gian phòng bên cạnh', 'nhấp nháy sau lớp màn sương mỏng', 'thoang thoảng quanh bức tượng đá',
  'dừng lại như đang chờ người ghé thăm', 'phát ra từ một quầy hàng kỳ lạ', 'hiện lên giữa trận pháp giao dịch',
  'khẽ gọi tên những lữ khách lạc bước', 'mang theo khí tức vừa thân thiện vừa quỷ dị', 'lập lòe bên cạnh đống linh thạch',
  'tỏa ra cảm giác thương lượng có điều kiện', 'ẩn hiện sau bức rèm lụa rách', 'vẽ nên ký hiệu trao đổi cổ xưa',
  'đung đưa theo gió lạnh hành lang', 'ngân lên giai điệu giao kèo bí ẩn',
];
const NPC_SUFFIXES = [
  'có vẻ là một Lữ Khách hoặc Thương Nhân Bí Cảnh.',
  'họ sẵn sàng trao rất nhiều LT nếu chịu đánh đổi chút sinh lực.',
  'cuộc giao dịch này lời nhiều nhưng sẽ để lại suy yếu nhẹ.',
  'tàn hồn cổ nhân thường hào phóng với hậu bối hữu duyên.',
  'một giao kèo máu đổi Linh Thạch đang chờ phía sau.',
  'không phải quái vật, nhưng cái giá phải trả không hoàn toàn miễn phí.',
  'lượng Linh Thạch mang lại khá cao so với rủi ro nhẹ.',
  'cần cân nhắc lượng HP hiện tại trước khi nhận lễ vật.',
  'một cơ duyên giao thương hiếm gặp giữa tầng sâu bí cảnh.',
  'nhân vật bí ẩn ấy dường như nắm giữ túi tiền rủng rỉnh.',
  'trao đổi chút huyết khí để đổi lấy tài phú tức thì.',
  'một cuộc gặp gỡ kỳ lạ không cần giao chiến trực diện.',
  'rất giống điểm dừng chân của thương nhân hắc thị.',
  'dù hơi tổn hao nhẹ nhưng lợi ích LT vô cùng đáng kể.',
  'lựa chọn an toàn hơn đối đầu Tinh Anh nếu muốn gom LT.',
];

const TRAP_PREFIXES = [
  'Mùi hôi thối nồng nặc', 'Làn khói tím u ám', 'Tiếng xích sắt rít lên', 'Vệt máu khô đen sẫm', 'Hàn khí âm trầm',
  'Những mũi tên gãy', 'Trận văn đỏ rực', 'Khe nứt không gian', 'Tiếng cười quái dị', 'Bụi độc lơ lửng',
  'Xương trắng chất đống', 'Áp suất ngột ngạt', 'Luồng hắc khí ăn mòn', 'Bóng tối đặc quánh',
];
const TRAP_ACTIONS = [
  'bốc lên từ những kẽ nứt dưới sàn', 'bám đầy lên khung cửa mục nát', 'rít qua từng khe đá lạnh lẽo',
  'chớp tắt liên hồi như sắp phát nổ', 'cuộn xoáy quanh bậc thềm vỡ nát', 'ẩn hiện dưới lớp tro tàn dày đặc',
  'phát ra tiếng cót két của cơ quan cổ', 'nhuộm đen cả một khoảng tường đá', 'tỏa ra hơi lạnh thấu tận xương tủy',
  'làm cỏ dại bên ngoài héo rũ tức thì', 'bắn ra từng tia lửa hắc ám', 'khiến la bàn linh lực quay cuồng',
  'rung lên từng hồi cảnh báo nguy hiểm', 'nuốt chửng mọi tia sáng chiếu vào',
];
const TRAP_SUFFIXES = [
  'rất giống cạm bẫy chí mạng của cổ mộ.',
  'bước nhầm vào đây chắc chắn mất nhiều HP và dính nguyền rủa.',
  'nguy cơ sập bẫy rất cao, gần như chẳng có bảo vật gì.',
  'một cơ quan tàn độc nhằm tiêu hao sinh lực người xông tháp.',
  'tuyệt đối nên tránh nếu không muốn hao hụt nghiêm trọng.',
  'bên trong chỉ toàn độc chướng và trận pháp tước đoạt.',
  'không có dấu vết của kho báu hay thủ vệ mang quà.',
  'nơi đây tỏa ra tử khí thuần túy của bẫy rập.',
  'kẻ bất cẩn sẽ trả giá đắt bằng máu và chỉ số chiến đấu.',
  'trực giác mách bảo đây là tử lộ.',
  'mọi dấu hiệu đều chỉ về một cái bẫy được giăng sẵn.',
  'lối đi này sặc mùi ám toán và độc khí.',
  'chỉ nhìn thôi đã thấy nguy cơ thương vong nặng nề.',
  'đừng để tò mò dẫn lối vào chỗ hiểm địa này.',
  'hậu quả của việc mở cửa này sẽ khiến boss cuối khó nhằn hơn nhiều.',
];

const NOISE_CLUES = [
  'Sương mù dày đặc che phủ cả ba lối đi, thần thức chỉ cảm nhận được tiếng gió hú mơ hồ.',
  'Trận pháp nhiễu loạn khiến linh khí từ cánh cửa này lúc ấm lúc lạnh, khó phân thật giả.',
  'Bụi thời gian phủ kín phù văn trên cửa, không thể đọc rõ điềm lành hay dữ.',
  'Âm thanh từ bên trong vọng ra bị vách đá dội lại nhiều lần, nghe chẳng rõ là tiếng cười hay tiếng gầm.',
  'Một luồng khí tức hỗn tạp gồm cả hương hoa lẫn mùi rỉ sét khiến trực giác dao động.',
  'Tầng này bị kết giới cổ phong ấn một phần, cảm ứng linh lực tạm thời bị làm mờ.',
  'Ánh sáng lập lòe phía sau cánh cửa chớp tắt thất thường, không rõ là bảo quang hay trận bẫy.',
  'Linh thú khẽ nghiêng đầu dò xét nhưng vẫn chưa thể xác định chính xác thứ ẩn sau cửa.',
];

function buildPool(prefixes, actions, suffixes) {
  const out = [];
  for (const p of prefixes) {
    for (const a of actions) {
      for (const s of suffixes) {
        out.push(`${p} ${a}, ${s}`);
      }
    }
  }
  return out;
}

export const CLUE_POOLS = {
  chest_buff: buildPool(CHEST_PREFIXES, CHEST_ACTIONS, CHEST_SUFFIXES),
  miniboss: buildPool(MINIBOSS_PREFIXES, MINIBOSS_ACTIONS, MINIBOSS_SUFFIXES),
  npc: buildPool(NPC_PREFIXES, NPC_ACTIONS, NPC_SUFFIXES),
  trap: buildPool(TRAP_PREFIXES, TRAP_ACTIONS, TRAP_SUFFIXES),
  noise: NOISE_CLUES,
};

export const TOTAL_DUNGEON_CLUES =
  CLUE_POOLS.chest_buff.length +
  CLUE_POOLS.miniboss.length +
  CLUE_POOLS.npc.length +
  CLUE_POOLS.trap.length +
  CLUE_POOLS.noise.length;

const ALL_REAL_TYPES = ['chest_buff', 'miniboss', 'npc', 'trap'];

function pickRandom(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

/**
 * Sinh manh mối cho 1 cánh cửa theo tỉ lệ:
 * - 90% chuẩn (đúng loại cửa)
 * - 5% nhiễu (mơ hồ)
 * - 5% sai lệch (gợi ý nhầm sang loại khác)
 */
export function generateDoorClue(actualType, probs = null, rng = Math.random) {
  const acc = Math.max(0, Number(probs?.accurateProb ?? 0.90));
  const noisy = Math.max(0, Number(probs?.noisyProb ?? 0.05));
  const mislead = Math.max(0, Number(probs?.misleadProb ?? 0.05));
  const total = Math.max(1e-9, acc + noisy + mislead);
  const roll = rng();
  if (roll < acc / total) {
    return { text: pickRandom(CLUE_POOLS[actualType] || CLUE_POOLS.chest_buff), fidelity: 'accurate' };
  }
  if (roll < (acc + noisy) / total) {
    return { text: pickRandom(CLUE_POOLS.noise), fidelity: 'noisy' };
  }
  const wrongTypes = ALL_REAL_TYPES.filter((t) => t !== actualType);
  const fakeType = pickRandom(wrongTypes);
  return { text: pickRandom(CLUE_POOLS[fakeType]), fidelity: 'misleading' };
}
