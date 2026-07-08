const { getSetting, setSetting } = require('./DatabaseService');

const DEFAULT_HOURS = {
    monday: { enabled: true, start: "08:00", end: "18:00" },
    tuesday: { enabled: true, start: "08:00", end: "18:00" },
    wednesday: { enabled: true, start: "08:00", end: "18:00" },
    thursday: { enabled: true, start: "08:00", end: "18:00" },
    friday: { enabled: true, start: "08:00", end: "18:00" },
    saturday: { enabled: false, start: "08:00", end: "12:00" },
    sunday: { enabled: false, start: "00:00", end: "00:00" }
};

const DEFAULT_OUT_OF_OFFICE_MSG = "Olá *{nome}*, no momento estamos fora do nosso horário de atendimento. Nosso expediente é de segunda a sexta das 08:00 às 18:00.";

class BusinessHoursService {
    async getSettings() {
        const hoursRaw = await getSetting('businessHours');
        const outOfOfficeTemplate = await getSetting('outOfOfficeMessageTemplate', DEFAULT_OUT_OF_OFFICE_MSG);
        
        let hours = DEFAULT_HOURS;
        if (hoursRaw) {
            try {
                hours = JSON.parse(hoursRaw);
            } catch (e) {
                console.error('Erro ao fazer parse de businessHours:', e);
            }
        }
        
        return { hours, outOfOfficeTemplate };
    }

    async saveSettings(hours, outOfOfficeTemplate) {
        if (hours) {
            await setSetting('businessHours', JSON.stringify(hours));
        }
        if (outOfOfficeTemplate !== undefined) {
            await setSetting('outOfOfficeMessageTemplate', outOfOfficeTemplate);
        }
        return true;
    }

    async isOutsideBusinessHours() {
        try {
            const { hours } = await this.getSettings();
            const now = new Date();
            
            const days = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
            const currentDayName = days[now.getDay()];
            const dayConfig = hours[currentDayName];

            if (!dayConfig || !dayConfig.enabled) {
                return true;
            }

            const currentHour = now.getHours();
            const currentMinute = now.getMinutes();
            const currentTimeVal = currentHour * 60 + currentMinute;

            const [startH, startM] = dayConfig.start.split(':').map(Number);
            const [endH, endM] = dayConfig.end.split(':').map(Number);
            const startTimeVal = startH * 60 + startM;
            const endTimeVal = endH * 60 + endM;

            if (currentTimeVal < startTimeVal || currentTimeVal > endTimeVal) {
                return true;
            }

            return false;
        } catch (e) {
            console.error('Erro no isOutsideBusinessHours:', e);
            return false;
        }
    }
}

module.exports = new BusinessHoursService();
